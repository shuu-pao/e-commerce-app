// The app's data: records in memory, saved on the device, with an outbox of
// changes not yet uploaded. Screens read it through hooks.ts; sync.ts uploads
// the outbox and merges what the other device changed.
import { randomUUID } from 'expo-crypto';

import { nextOrderNumber, stillEditable } from '@/domain/checkout';
import { mergeRemote, nextStamp, type Tables } from '@/domain/merge';
import { planPhotos, type PhotoItem } from '@/domain/photos';
import type { Buyer, CollectionName, Collections, Id, Order, OrderLine, OrderTag, Product, ShopDetails, ShopEvent, StockAdjustment } from '@/domain/types';
import { COLLECTIONS, ONLINE_EVENT_ID, SHOP_ID } from '@/domain/types';

import * as storage from './storage';
import { supabase } from './supabase';

/** Without Supabase nothing ever uploads, so don't keep an outbox (it would only grow). */
const TRACK = supabase !== null;

export type Db = { [K in CollectionName]: Record<Id, Collections[K]> };

export interface Cart {
  lines: OrderLine[];
  /** Set while a past order is open for editing. */
  editingOrderId: Id | null;
}

/** Per-device settings; never synced. */
export interface Settings {
  currentEventId: Id | null;
  /**
   * The last time "Selling at" moved by itself (round 9): to which event (it never moves there
   * twice), from which (for Undo) and when (the notice shows for a minute).
   */
  autoSwitched?: { id: Id; from: Id | null; at: string } | null;
  /** Server time of the newest change already pulled. */
  lastPulledAt: string | null;
  /** Who signed in on this device. Kept while offline, so selling never locks out. */
  signedInEmail: string | null;
  /** Catalog photo files this device already uploaded (src/data/catalog.ts). */
  publishedPhotos?: string[];
  /** Downloaded every photo record once (sync.ts: versions before them skipped those rows). */
  photosPulled?: boolean;
  /** Downloaded the shop details record once (same reason: versions before it skipped it). */
  shopPulled?: boolean;
}

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  error: string | null;
}

export interface AppState {
  ready: boolean;
  db: Db;
  /** "collection/id" keys of records changed here and not yet uploaded. */
  outbox: Record<string, true>;
  settings: Settings;
  cart: Cart;
  sync: SyncStatus;
  /** Set when saving to the device failed (for example, storage full). */
  saveError: string | null;
}

const emptyDb = (): Db => ({ products: {}, categories: {}, events: {}, orders: {}, stock: {}, photos: {}, shop: {} });
const emptyCart = (): Cart => ({ lines: [], editingOrderId: null });

let state: AppState = {
  ready: false,
  db: emptyDb(),
  outbox: {},
  settings: { currentEventId: null, lastPulledAt: null, signedInEmail: null },
  cart: emptyCart(),
  sync: { online: true, syncing: false, lastSyncedAt: null, error: null },
  saveError: null,
};

const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setState(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

// ---- Saving to the device -------------------------------------------------

const key = (collection: CollectionName, id: Id) => `${collection}/${id}`;
const SETTINGS_KEY = 'local/settings';
const CART_KEY = 'local/cart';
const OUTBOX_KEY = 'local/outbox';

let writes: Promise<void> = Promise.resolve();

/** Writes run one after another, so a later write never lands before an earlier one. */
function persist(entries: [string, unknown][]) {
  writes = writes
    .then(() => storage.setMany(entries))
    .then(() => {
      if (state.saveError) setState({ saveError: null });
    })
    .catch((e: unknown) => {
      console.error('Saving to the device failed', e);
      setState({ saveError: 'Saving on this device failed. Free up storage, then try again.' });
    });
}

export function whenSaved(): Promise<void> {
  return writes;
}

export async function loadFromDevice(): Promise<void> {
  const all = await storage.loadAll();
  const db = emptyDb();
  let settings = state.settings;
  let cart = state.cart;
  let outbox: Record<string, true> = {};
  for (const [k, value] of all) {
    if (k === SETTINGS_KEY) settings = { ...settings, ...(value as Partial<Settings>) };
    else if (k === CART_KEY) cart = value as Cart;
    else if (k === OUTBOX_KEY) outbox = value as Record<string, true>;
    else {
      const [collection, id] = k.split('/') as [CollectionName, Id];
      if (COLLECTIONS.includes(collection)) (db[collection] as Record<Id, unknown>)[id] = value;
    }
  }
  setState({ db, settings, cart, outbox, ready: true });
  if (!db.events[ONLINE_EVENT_ID]) {
    // Fixed id and an old timestamp, so both devices create the same record and any rename wins.
    writeRecords('events', [{ id: ONLINE_EVENT_ID, name: 'Online', startDate: null, endDate: null, updatedAt: '2000-01-01T00:00:00.000Z' }], true);
  }
  void storage.requestPersistence();
}

// ---- Records ---------------------------------------------------------------

export function newId(): Id {
  return randomUUID();
}

function writeRecords<K extends CollectionName>(collection: K, records: Collections[K][], toOutbox: boolean) {
  const table = { ...state.db[collection] } as Record<Id, Collections[K]>;
  const outbox = { ...state.outbox };
  const track = toOutbox && TRACK;
  for (const r of records) {
    table[r.id] = r;
    if (track) outbox[key(collection, r.id)] = true;
  }
  setState({ db: { ...state.db, [collection]: table }, outbox: track ? outbox : state.outbox });
  const entries: [string, unknown][] = records.map((r) => [key(collection, r.id), r]);
  if (track) entries.push([OUTBOX_KEY, outbox]);
  persist(entries);
}

type Draft<K extends CollectionName> = Omit<Collections[K], 'updatedAt'>;

/** Creates or replaces records and queues them for upload. */
export function save<K extends CollectionName>(collection: K, ...drafts: Draft<K>[]): Collections[K][] {
  const records = drafts.map(
    (d) => ({ ...d, updatedAt: nextStamp(state.db[collection][d.id]?.updatedAt) }) as Collections[K],
  );
  writeRecords(collection, records, true);
  return records;
}

/** Soft delete: the record stays (past orders still show its name) and the deletion syncs. */
export function remove(collection: CollectionName, id: Id) {
  const existing = state.db[collection][id];
  if (existing) save(collection, { ...existing, deleted: true });
}

// ---- Merging the other device's changes -------------------------------------

export interface RemoteRecord {
  collection: CollectionName;
  record: Collections[CollectionName];
}

/** Newer wins. A local change that is newer than the server's copy stays and uploads next. */
export function applyRemote(rows: RemoteRecord[]) {
  const merged = mergeRemote(state.db as unknown as Tables, state.outbox, rows);
  if (!merged.changed) return;
  setState({ db: merged.tables as unknown as Db, outbox: merged.outbox });
  persist([...merged.written, [OUTBOX_KEY, merged.outbox]]);
}

/** Clears outbox entries whose record hasn't changed again since it was uploaded. */
export function markUploaded(uploaded: { collection: CollectionName; id: Id; updatedAt: string }[]) {
  const outbox = { ...state.outbox };
  for (const u of uploaded) {
    if (state.db[u.collection][u.id]?.updatedAt === u.updatedAt) delete outbox[key(u.collection, u.id)];
  }
  setState({ outbox });
  persist([[OUTBOX_KEY, outbox]]);
}

/** Queues every record for upload: on first sign-in, data made before syncing reaches the server. */
export function queueEverything() {
  const outbox = { ...state.outbox };
  for (const collection of COLLECTIONS) for (const id of Object.keys(state.db[collection])) outbox[key(collection, id)] = true;
  setState({ outbox });
  persist([[OUTBOX_KEY, outbox]]);
}

export function outboxRecords(): RemoteRecord[] {
  return Object.keys(state.outbox).flatMap((k) => {
    const [collection, id] = k.split('/') as [CollectionName, Id];
    const record = state.db[collection]?.[id];
    return record ? [{ collection, record }] : [];
  });
}

export function pendingOrderCount(s: AppState = state): number {
  return Object.keys(s.outbox).filter((k) => k.startsWith('orders/')).length;
}

// ---- Settings, sync status ---------------------------------------------------

export function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  setState({ settings });
  persist([[SETTINGS_KEY, settings]]);
}

export function updateSync(patch: Partial<SyncStatus>) {
  setState({ sync: { ...state.sync, ...patch } });
}

/** Signs this device out: forgets every record. Callers check the outbox first. */
export async function clearDevice() {
  await whenSaved();
  await storage.clearAll();
  setState({
    db: emptyDb(),
    outbox: {},
    cart: emptyCart(),
    settings: { currentEventId: null, lastPulledAt: null, signedInEmail: null },
  });
}

// ---- Cart ------------------------------------------------------------------

function setCart(cart: Cart) {
  setState({ cart });
  persist([[CART_KEY, cart]]);
}

const sameItem = (a: OrderLine, b: OrderLine) => a.productId === b.productId && a.variantId === b.variantId;

export function cartAdd(line: OrderLine) {
  const lines = state.cart.lines;
  const found = lines.find((l) => sameItem(l, line));
  setCart({
    ...state.cart,
    lines: found ? lines.map((l) => (l === found ? { ...l, qty: l.qty + line.qty } : l)) : [...lines, line],
  });
}

export function cartSetQty(line: OrderLine, qty: number) {
  setCart({
    ...state.cart,
    lines: qty <= 0 ? state.cart.lines.filter((l) => !sameItem(l, line)) : state.cart.lines.map((l) => (sameItem(l, line) ? { ...l, qty } : l)),
  });
}

export function cartClear() {
  setCart(emptyCart());
}

/** Opens a past order in the cart, so its items can be swapped. */
export function cartEditOrder(order: Order) {
  setCart({ lines: order.lines.map((l) => ({ ...l })), editingOrderId: order.id });
}

// ---- Orders, stock, products --------------------------------------------------

export type OrderDraft = Omit<Order, 'id' | 'updatedAt' | 'number' | 'createdAt'>;

/**
 * Saves the checkout as a new order, or updates the order being edited, then empties the cart.
 * An order deleted while it was open for editing stays deleted: the cart becomes a new order.
 */
export function placeOrder(draft: OrderDraft): Order {
  const editing = stillEditable(state.cart.editingOrderId ? state.db.orders[state.cart.editingOrderId] : undefined);
  const now = new Date().toISOString();
  const [order] = save('orders', {
    ...withPaidAt(draft, editing, now),
    // Checkout has no tag field: Edit order and Mark as paid keep the order's tag (round 11).
    ...(editing?.tag ? { tag: editing.tag } : {}),
    id: editing?.id ?? newId(),
    number: editing?.number ?? nextOrderNumber(Object.values(state.db.orders)),
    createdAt: editing?.createdAt ?? now,
  });
  cartClear();
  return order;
}

/**
 * When an order was paid: a not-paid order paid now (Mark as paid) gets today; one already paid
 * keeps its day; a new order paid at checkout needs none (paid when placed).
 */
function withPaidAt(draft: OrderDraft, before: Order | undefined, now: string): OrderDraft {
  const { paidAt, ...rest } = draft;
  void paidAt;
  if (draft.notPaid) return { ...rest, notPaid: true };
  if (before?.notPaid) return { ...rest, notPaid: false, paidAt: now };
  return before?.paidAt ? { ...rest, notPaid: false, paidAt: before.paidAt } : { ...rest, notPaid: false };
}

/** Saves the seller's note on an order and whether the invoice and receipt show it (Order summary). */
export function saveNote(order: Order, note: string, onDocs: boolean) {
  const text = note.trim();
  save('orders', { ...order, note: text || undefined, noteOnDocs: text && onDocs ? true : undefined });
}

/** Sets the order's tag (round 11), or takes it off with null. */
export function saveTag(order: Order, tag: OrderTag | null) {
  save('orders', { ...order, tag: tag ?? undefined });
}

/** Ticks "Make an invoice" on an order already placed (Order summary). */
export function makeInvoice(order: Order, buyer: Buyer) {
  save('orders', { ...order, invoice: true, buyer });
}

// ---- Shop details -----------------------------------------------------------------

export function saveShop(details: Omit<ShopDetails, 'id' | 'updatedAt'>): ShopDetails {
  return save('shop', { ...details, id: SHOP_ID })[0];
}

export function adjustStock(productId: Id, variantId: Id, delta: number) {
  if (delta === 0) return;
  const adjustment: Omit<StockAdjustment, 'updatedAt'> = {
    id: newId(), productId, variantId, delta, createdAt: new Date().toISOString(),
  };
  save('stock', adjustment);
}

/**
 * Saves a product's photos after the covers (src/domain/photos.ts). Pass every list the product
 * keeps: photos of colours left out, or of a deleted product (no lists), are deleted.
 */
export function savePhotos(productId: Id, lists: { variantId: Id | null; items: PhotoItem[] }[]) {
  const { save: changed, drop } = planPhotos(Object.values(state.db.photos), productId, lists, newId);
  const drafts = [...changed, ...drop.map((r) => ({ ...r, photo: '', deleted: true }))];
  if (drafts.length) save('photos', ...drafts);
}

export function setCurrentEvent(id: Id | null) {
  updateSettings({ currentEventId: id });
}

export type { Product, ShopEvent };
