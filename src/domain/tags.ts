import type { Order, OrderTag } from './types.ts';

/**
 * Order tags (client, round 11): where an order stands besides being paid, mostly for online orders.
 * Unpaid and Paid aren't tags: All orders' Payment column already shows them (`notPaid`).
 * "To confirm" means the buyer hasn't confirmed the order yet. Orders sold at the table need none.
 * The stage picks the colour: waiting (amber), still to hand over (berry), done (green, with a check).
 */
export const ORDER_TAGS: { value: OrderTag; label: string; stage: 'wait' | 'todo' | 'done' }[] = [
  { value: 'confirm', label: 'To confirm', stage: 'wait' },
  { value: 'pickup', label: 'For pickup', stage: 'todo' },
  { value: 'delivery', label: 'For delivery', stage: 'todo' },
  { value: 'shipping', label: 'For shipping', stage: 'todo' },
  { value: 'pickedUp', label: 'Picked up', stage: 'done' },
  { value: 'shipped', label: 'Shipped', stage: 'done' },
  { value: 'delivered', label: 'Delivered', stage: 'done' },
];

/** The tag's name and stage; undefined for no tag, or one this app version doesn't know. */
export function tagInfo(tag: OrderTag | undefined) {
  return ORDER_TAGS.find((t) => t.value === tag);
}

/** How many orders have each tag, in the tags' own order, leaving out tags no order has. */
export function tagCounts(orders: Pick<Order, 'tag'>[]): { tag: OrderTag; label: string; count: number }[] {
  return ORDER_TAGS.map((t) => ({ tag: t.value, label: t.label, count: orders.filter((o) => o.tag === t.value).length })).filter((t) => t.count > 0);
}
