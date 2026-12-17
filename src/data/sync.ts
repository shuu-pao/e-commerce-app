// Uploads the outbox and downloads changes from the other device, whenever there's internet.
// Works offline-first: selling never waits on this. See docs/BRIEF.md, "Offline plan".
import { AppState as RNAppState, Platform } from 'react-native';

import { classifySyncError } from '@/domain/syncError';
import type { CollectionName, Collections } from '@/domain/types';

import { publishPhotos } from './catalog';
import * as store from './store';
import { supabase } from './supabase';

const MAX_BATCH_BYTES = 800_000; // photos make records big; keep each request well under API limits
const MAX_BATCH_ROWS = 200; // the server refuses more than 500 records per upload
const PAGE = 500;

let running = false;
let runAgain = false;
let timer: ReturnType<typeof setTimeout> | null = null;
/** After repeated failures (not just "offline"), automatic retries wait longer: 1, 2, 4… up to 15 minutes. */
let failures = 0;
let retryAt = 0;

export const syncEnabled = supabase !== null;

function isNetworkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e);
  return /fetch|network|load failed|timed? ?out/i.test(msg);
}

/** supabase-js returns the HTTP status beside the error, not on it; classifySyncError needs it on. */
function withStatus(error: object, status: number) {
  return Object.assign(error, { status });
}

/**
 * The saved login can vanish from the browser while the app's own data stays (seen on an iPad
 * in Chrome, 2026-12-16): requests then go as an anonymous visitor and the server refuses them.
 */
async function hasLogin(): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error; // offline or a rejected refresh: classifySyncError sorts it out
  return !!data.session;
}

function* batches(records: store.RemoteRecord[]) {
  let batch: store.RemoteRecord[] = [];
  let size = 0;
  for (const r of records) {
    const bytes = JSON.stringify(r.record).length;
    if (batch.length && (size + bytes > MAX_BATCH_BYTES || batch.length >= MAX_BATCH_ROWS)) {
      yield batch;
      batch = [];
      size = 0;
    }
    batch.push(r);
    size += bytes;
  }
  if (batch.length) yield batch;
}

async function push() {
  if (!supabase) return;
  const all = store.outboxRecords();
  // Photos, then the shop details, upload last, in requests of their own: if they fail (say the
  // server's migration isn't re-run yet), orders and products still get through.
  const late = (c: string) => c === 'photos' || c === 'shop';
  const groups = [
    all.filter((r) => !late(r.collection)),
    all.filter((r) => r.collection === 'photos'),
    all.filter((r) => r.collection === 'shop'),
  ];
  for (const batch of groups.flatMap((group) => [...batches(group)])) {
    const rows = batch.map(({ collection, record }) => ({
      collection,
      id: record.id,
      data: record,
      updated_at: record.updatedAt,
      deleted: !!record.deleted,
    }));
    const { error, status } = await supabase.rpc('push_records', { rows });
    if (error) throw withStatus(error, status);
    store.markUploaded(batch.map(({ collection, record }) => ({ collection, id: record.id, updatedAt: record.updatedAt })));
  }
}

const EPOCH = '1970-01-01T00:00:00.000Z';

/** Downloads rows changed after `since` (one collection, or all); returns the newest server time seen, at least `newest`. */
async function download(since: string, newest: string | null, collection?: CollectionName): Promise<string | null> {
  if (!supabase) return newest;
  for (let offset = 0; ; offset += PAGE) {
    let query = supabase.from('records').select('collection, data, synced_at').gt('synced_at', since);
    if (collection) query = query.eq('collection', collection);
    const { data, error, status } = await query.order('synced_at').order('id').range(offset, offset + PAGE - 1);
    if (error) throw withStatus(error, status);
    store.applyRemote(
      data.map((row) => ({
        collection: row.collection as CollectionName,
        record: row.data as Collections[CollectionName],
      })),
    );
    for (const row of data) {
      if (!newest || Date.parse(row.synced_at) > Date.parse(newest)) newest = row.synced_at as string;
    }
    if (data.length < PAGE) break;
  }
  return newest;
}

async function pull() {
  const { lastPulledAt: cursor, photosPulled, shopPulled } = store.getState().settings;
  // Re-read a few seconds back: a change committed just as we last read can carry an older time.
  const newest = await download(cursor ? new Date(Date.parse(cursor) - 5000).toISOString() : EPOCH, cursor);
  // An empty first download still counts as done (the epoch means "nothing newer seen yet").
  const done = newest ?? EPOCH;
  if (done !== cursor) store.updateSettings({ lastPulledAt: done });
  if (!photosPulled) {
    // App versions before photo records skipped those rows but moved past them: fetch them all once.
    if (cursor) await download(EPOCH, null, 'photos');
    store.updateSettings({ photosPulled: true });
  }
  if (!shopPulled) {
    // The same for the shop details (invoices, added 2026-11-22).
    if (cursor) await download(EPOCH, null, 'shop');
    store.updateSettings({ shopPulled: true });
  }
}

/** `force` (the seller tapping the sync box) skips the back-off wait. */
export async function syncNow(force = false): Promise<void> {
  if (!supabase || !store.getState().settings.signedInEmail) return;
  if (!force && Date.now() < retryAt) return;
  if (running) {
    runAgain = true;
    return;
  }
  running = true;
  store.updateSync({ syncing: true });
  try {
    if (!(await hasLogin())) throw withStatus(new Error('No saved login on this device'), 401);
    await push();
    await pull();
    // The catalog's photos never hold up selling: a failure here only waits for the next sync.
    await publishPhotos().catch((e: unknown) => console.warn('Uploading catalog photos failed', e));
    store.updateSync({ online: true, error: null, lastSyncedAt: new Date().toISOString() });
    failures = 0;
    retryAt = 0;
  } catch (e) {
    const failure = classifySyncError(e);
    if (failure.kind === 'offline') store.updateSync({ online: false, error: null });
    else if (failure.kind === 'signedOut') {
      // Show the sign-in screen again. Nothing on the device is lost; unsent orders upload after signing in.
      // No back-off: signing in syncs at once.
      store.updateSync({ online: true, error: null });
      store.updateSettings({ signedInEmail: null });
    } else {
      failures += 1;
      retryAt = Date.now() + Math.min(60_000 * 2 ** (failures - 1), 15 * 60_000);
      store.updateSync({ online: true, error: failure.message });
    }
  } finally {
    running = false;
    store.updateSync({ syncing: false });
    if (runAgain) {
      runAgain = false;
      schedule(500);
    }
  }
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, ms);
}

/** Starts background syncing; returns a function that stops it. */
export function startSync(): () => void {
  if (!supabase) return () => {};
  const cleanups: (() => void)[] = [];

  let outboxSize = Object.keys(store.getState().outbox).length;
  cleanups.push(
    store.subscribe(() => {
      const size = Object.keys(store.getState().outbox).length;
      if (size > outboxSize) schedule(1500);
      outboxSize = size;
    }),
  );

  const interval = setInterval(() => void syncNow(), 60_000);
  cleanups.push(() => clearInterval(interval));

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const online = () => {
      store.updateSync({ online: true });
      void syncNow();
    };
    const offline = () => store.updateSync({ online: false });
    const visible = () => document.visibilityState === 'visible' && void syncNow();
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    store.updateSync({ online: navigator.onLine });
    cleanups.push(() => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
    });
  } else {
    const sub = RNAppState.addEventListener('change', (s) => s === 'active' && void syncNow());
    cleanups.push(() => sub.remove());
  }

  void syncNow();
  return () => {
    for (const c of cleanups) c();
    if (timer) clearTimeout(timer);
  };
}

// ---- Signing in and out --------------------------------------------------------

export async function signIn(email: string, password: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    if (isNetworkError(error)) return 'No internet. Signing in needs a connection the first time.';
    if (error.status === 429) return 'Too many sign-in attempts from this network. Wait a few minutes, then try again.';
    return 'Wrong email or password.';
  }
  // Never synced before (device-only data, or a fresh device): upload everything once.
  if (!store.getState().settings.lastPulledAt) store.queueEverything();
  store.updateSettings({ signedInEmail: email.trim() });
  void syncNow();
  return null;
}

/** Emails a link that opens the app on "Set your password". */
export async function sendPasswordReset(email: string): Promise<string | null> {
  if (!supabase) return null;
  const redirectTo = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (!error) return null;
  if (isNetworkError(error)) return 'No internet. Try again when you are online.';
  if (/rate|seconds|too many/i.test(error.message)) return 'Too many emails were sent just now. Wait a few minutes, then try again.';
  return error.message;
}

/**
 * Checks the session an emailed link just created. A link for a different account than the one
 * signed in on this device is refused (someone could send the seller a link to their own account),
 * and the device asks for a normal sign-in again, keeping its data.
 */
export async function checkLinkSession(): Promise<'ok' | 'none' | 'otherAccount'> {
  if (!supabase) return 'none';
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user.email;
  if (!email) return 'none';
  const current = store.getState().settings.signedInEmail;
  if (current && current.toLowerCase() !== email.toLowerCase()) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    store.updateSettings({ signedInEmail: null });
    return 'otherAccount';
  }
  return 'ok';
}

/**
 * Sets a new password for whoever is signed in: after an invitation or reset link, or from
 * "Change password". Finishes signing this device in if it wasn't already.
 */
export async function setNewPassword(password: string, currentPassword?: string): Promise<string | null> {
  if (!supabase) return null;
  if (currentPassword !== undefined) {
    // Changing a known password: prove it's the owner first, not just someone holding the iPad.
    const email = store.getState().settings.signedInEmail ?? '';
    const check = await supabase.auth.signInWithPassword({ email, password: currentPassword });
    if (check.error) return isNetworkError(check.error) ? 'No internet. Changing the password needs a connection.' : 'The current password is wrong.';
  }
  const { data, error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (isNetworkError(error)) return 'No internet. Changing the password needs a connection.';
    if (/different/i.test(error.message)) return 'That is the current password. Choose a new one.';
    if (/session|jwt|auth/i.test(error.message)) return 'This link has expired. Ask for a new one.';
    return error.message;
  }
  // Sign out every other device that knew the old password.
  await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined);
  const email = data.user?.email ?? null;
  if (email && !store.getState().settings.signedInEmail) {
    // Signing this device in (checkLinkSession already refused other accounts).
    if (!store.getState().settings.lastPulledAt) store.queueEverything();
    store.updateSettings({ signedInEmail: email });
  }
  void syncNow();
  return null;
}

/** Refuses while orders still wait to upload, so nothing sold is lost. */
export async function signOut(): Promise<string | null> {
  if (!supabase) return null;
  const waiting = Object.keys(store.getState().outbox).length;
  if (waiting) return `${waiting} change${waiting === 1 ? '' : 's'} still need to upload. Connect to the internet and wait for them to sync first.`;
  // Revoke the session on the server; if that can't happen (offline), still remove it from this device.
  const { error } = await supabase.auth.signOut().catch((e: unknown) => ({ error: e }));
  if (error) {
    const local = await supabase.auth.signOut({ scope: 'local' }).catch((e: unknown) => ({ error: e }));
    if (local.error) return 'Signing out failed. Close the app, open it again and try once more.';
  }
  await store.clearDevice();
  return null;
}
