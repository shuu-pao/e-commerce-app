/// <reference types="node" />
// Event status, the "Selling at" switch and the event lists (client, round 9). Run with `npm test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { autoSwitchTarget, checkoutEvents, eventDays, eventGroups, eventState, stateLabel, statusOf } from './events.ts';
import type { ShopEvent } from './types.ts';
import { ONLINE_EVENT_ID } from './types.ts';

const ev = (id: string, startDate: string | null, endDate: string | null, more: Partial<ShopEvent> = {}): ShopEvent => ({
  id, name: id, startDate, endDate, updatedAt: '2026-12-01T00:00:00.000Z', ...more,
});
/** A local time on a day, like the device's clock. */
const t = (day: string, time = '00:00') => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
};
const online = ev(ONLINE_EVENT_ID, null, null, { name: 'Online' });

test('events: days and all-day status', () => {
  const week2 = ev('week2', '2026-12-05', '2026-12-06');
  assert.deepEqual(eventDays(week2), ['2026-12-05', '2026-12-06']);
  assert.equal(eventState(online, t('2026-12-05')), null);
  assert.deepEqual(eventState(week2, t('2026-12-05', '09:00')), { kind: 'live', until: null, day: 1, days: 2 });
  assert.equal(eventState(week2, t('2026-12-06', '23:59'))?.kind, 'live');
  assert.equal(eventState(week2, t('2026-12-07'))?.kind, 'ended');
  const soon = eventState(week2, t('2026-12-02', '10:00'))!;
  assert.equal(stateLabel(soon, t('2026-12-02', '10:00')), 'In 3 days');
  assert.equal(stateLabel(soon, t('2026-12-04', '10:00')), 'Tomorrow');
});

test('events: opening hours', () => {
  const fair = ev('fair', '2026-12-12', '2026-12-13', { opens: '15:00', closes: '18:00' });
  const before = eventState(fair, t('2026-12-12', '14:15'))!;
  assert.equal(stateLabel(before, t('2026-12-12', '14:15')), 'Opens at 3 PM · in 45 min');
  assert.equal(stateLabel(eventState(fair, t('2026-12-12', '09:00'))!, t('2026-12-12', '09:00')), 'Opens at 3 PM');
  const live = eventState(fair, t('2026-12-12', '15:00'))!;
  assert.equal(stateLabel(live, t('2026-12-12', '15:00')), 'Live until 6 PM');
  // Between the two days: back tomorrow.
  const between = eventState(fair, t('2026-12-12', '18:00'))!;
  assert.equal(stateLabel(between, t('2026-12-12', '18:00')), 'Back tomorrow at 3 PM');
  assert.equal(eventState(fair, t('2026-12-13', '18:01'))?.kind, 'ended');
  assert.equal(stateLabel(eventState(fair, t('2026-12-11', '20:00'))!, t('2026-12-11', '20:00')), 'Tomorrow at 3 PM');
});

test('events: closing after midnight', () => {
  const night = ev('night', '2026-12-12', '2026-12-12', { opens: '18:00', closes: '01:00' });
  const s = eventState(night, t('2026-12-13', '00:30'))!;
  assert.equal(s.kind, 'live');
  assert.equal(stateLabel(s, t('2026-12-13', '00:30')), 'Live until 1 AM');
  assert.equal(eventState(night, t('2026-12-13', '01:00'))?.kind, 'ended');
});

test('events: the status bar picks what is on and the next one', () => {
  const now = t('2026-12-09', '10:00');
  const bazaar = ev('bazaar', '2026-12-09', '2026-12-10');
  const fair = ev('fair', '2026-12-12', '2026-12-13');
  const market = ev('market', '2026-12-20', '2026-12-20');
  const s = statusOf([online, market, fair, bazaar, ev('old', '2026-11-22', '2026-11-23')], now);
  assert.deepEqual(s.live.map((x) => x.event.id), ['bazaar']);
  assert.equal(s.next?.event.id, 'fair');
  assert.deepEqual(statusOf([online, ev('old', '2026-11-22', null)], now), { live: [], next: null });
});

test('events: Selling at moves on the first day, once', () => {
  const week2 = ev('week2', '2026-12-05', '2026-12-06');
  const bazaar = ev('bazaar', '2026-12-09', '2026-12-10');
  const fair = ev('fair', '2026-12-12', '2026-12-12', { opens: '15:00', closes: '18:00' });
  const events = [online, week2, bazaar, fair];
  assert.equal(autoSwitchTarget(events, 'week2', t('2026-12-09', '07:00'), null), 'bazaar');
  assert.equal(autoSwitchTarget(events, null, t('2026-12-09', '07:00'), null), 'bazaar');
  assert.equal(autoSwitchTarget(events, ONLINE_EVENT_ID, t('2026-12-09', '07:00'), null), 'bazaar');
  // Only on the first day, and only once: she may have picked another event by hand since.
  assert.equal(autoSwitchTarget(events, 'week2', t('2026-12-10', '07:00'), null), null);
  assert.equal(autoSwitchTarget(events, 'week2', t('2026-12-09', '07:00'), 'bazaar'), null);
  // With hours, at the opening time.
  assert.equal(autoSwitchTarget(events, 'bazaar', t('2026-12-12', '14:00'), 'bazaar'), null);
  assert.equal(autoSwitchTarget(events, 'bazaar', t('2026-12-12', '15:00'), 'bazaar'), 'fair');
  // Not away from an event that is still on today.
  const other = ev('other', '2026-12-08', '2026-12-09');
  assert.equal(autoSwitchTarget([...events, other], 'other', t('2026-12-09', '07:00'), null), null);
});

test('events: Checkout lists Selling at, today, Online and the order\'s own event', () => {
  const today = '2026-12-09';
  const bazaar = ev('bazaar', '2026-12-09', '2026-12-10');
  const pop = ev('pop', '2026-12-09', '2026-12-09');
  const old = ev('old', '2026-11-22', '2026-11-23');
  const undated = ev('undated', null, null);
  const gone = ev('gone', '2026-12-09', '2026-12-09', { deleted: true });
  const ids = (list: ShopEvent[]) => list.map((e) => e.id);
  const all = [online, old, undated, pop, bazaar, gone];
  assert.deepEqual(ids(checkoutEvents(all, today, 'bazaar', null)), ['bazaar', 'pop', ONLINE_EVENT_ID]);
  // Selling at an event that ended yesterday (selling past midnight) still comes first.
  assert.deepEqual(ids(checkoutEvents(all, today, 'old', 'old')), ['old', 'bazaar', 'pop', ONLINE_EVENT_ID]);
  // Editing an old order keeps its event.
  assert.deepEqual(ids(checkoutEvents(all, today, 'bazaar', 'old')), ['bazaar', 'pop', ONLINE_EVENT_ID, 'old']);
});

test('events: All orders keeps today on the row, the rest in Other events', () => {
  const g = eventGroups(
    [online, ev('week1', '2026-11-28', '2026-11-30'), ev('bazaar', '2026-12-09', '2026-12-10'), ev('week2', '2026-12-05', '2026-12-06'), ev('next', '2026-12-20', null), ev('soon', '2026-12-12', '2026-12-13'), ev('undated', null, null)],
    '2026-12-09',
  );
  assert.deepEqual(g.today.map((e) => e.id), ['bazaar']);
  assert.deepEqual(g.upcoming.map((e) => e.id), ['soon', 'next']);
  assert.deepEqual(g.past.map((e) => e.id), ['week2', 'week1', 'undated']);
});
