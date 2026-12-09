// When an event is on (round 9): its days from First day to Last day, and optionally the same
// opening hours on each of them. The status bar, the Events page, Checkout's event list and the
// event lists of All orders and Reports all read events through here.

import { addDays, dateKey, daysBetween, keyToDate } from './dates.ts';
import type { Id, ShopEvent } from './types.ts';
import { ONLINE_EVENT_ID } from './types.ts';

/** Longest event the day list covers; anything longer is surely a typo in the dates. */
const MAX_DAYS = 31;

const isTime = (t: string | null | undefined): t is string => !!t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** Opens and Closes are both set: the event is on only during those hours on each of its days. */
export function hasHours(e: Pick<ShopEvent, 'opens' | 'closes'>): boolean {
  return isTime(e.opens) && isTime(e.closes) && e.opens !== e.closes;
}

/** Its days as YYYY-MM-DD, First day to Last day. None for an event without dates (Online). */
export function eventDays(e: Pick<ShopEvent, 'startDate' | 'endDate'>): string[] {
  if (!e.startDate) return [];
  const last = e.endDate && e.endDate > e.startDate ? e.endDate : e.startDate;
  const n = Math.min(daysBetween(e.startDate, last) + 1, MAX_DAYS);
  return Array.from({ length: n }, (_, i) => addDays(e.startDate!, i));
}

/** The event's dates include this day. */
export function isOnDay(e: Pick<ShopEvent, 'startDate' | 'endDate'>, day: string): boolean {
  if (!e.startDate) return false;
  const last = e.endDate && e.endDate > e.startDate ? e.endDate : e.startDate;
  return day >= e.startDate && day <= last;
}

function at(day: string, time: string): Date {
  const d = keyToDate(day);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

/**
 * When it is on, one window per day: its hours, or the whole day without hours. A Closes time
 * earlier than Opens runs past midnight (a night market from 6 PM to 1 AM).
 */
export function eventWindows(e: ShopEvent): { day: string; start: Date; end: Date }[] {
  const hours = hasHours(e);
  return eventDays(e).map((day) => {
    if (!hours) return { day, start: keyToDate(day), end: keyToDate(addDays(day, 1)) };
    const start = at(day, e.opens!);
    const end = at(e.closes! < e.opens! ? addDays(day, 1) : day, e.closes!);
    return { day, start, end };
  });
}

export type EventState =
  /** On now. `until` is the closing time, or null for an event without hours (on all day). */
  | { kind: 'live'; until: Date | null; day: number; days: number }
  /** Not on yet, or between two of its days: `at` is when it next opens. */
  | { kind: 'soon'; at: Date; started: boolean; hours: boolean }
  | { kind: 'ended' };

/** Where an event stands at this moment; null for one without dates (Online). */
export function eventState(e: ShopEvent, now: Date): EventState | null {
  const ws = eventWindows(e);
  if (!ws.length) return null;
  const t = now.getTime();
  const i = ws.findIndex((w) => w.start.getTime() <= t && t < w.end.getTime());
  if (i >= 0) return { kind: 'live', until: hasHours(e) ? ws[i].end : null, day: i + 1, days: ws.length };
  const next = ws.findIndex((w) => w.start.getTime() > t);
  if (next >= 0) return { kind: 'soon', at: ws[next].start, started: next > 0, hours: hasHours(e) };
  return { kind: 'ended' };
}

const listed = (e: ShopEvent) => !e.deleted && e.id !== ONLINE_EVENT_ID;

/** What the status bar shows: the events on now, and the next one to open. */
export function statusOf(events: ShopEvent[], now: Date): { live: { event: ShopEvent; state: Extract<EventState, { kind: 'live' }> }[]; next: { event: ShopEvent; state: Extract<EventState, { kind: 'soon' }> } | null } {
  const live: { event: ShopEvent; state: Extract<EventState, { kind: 'live' }> }[] = [];
  let next: { event: ShopEvent; state: Extract<EventState, { kind: 'soon' }> } | null = null;
  for (const event of events.filter(listed)) {
    const state = eventState(event, now);
    if (state?.kind === 'live') live.push({ event, state });
    else if (state?.kind === 'soon' && (!next || state.at < next.state.at)) next = { event, state };
  }
  live.sort((a, b) => (a.event.startDate ?? '').localeCompare(b.event.startDate ?? '') || a.event.name.localeCompare(b.event.name));
  return { live, next };
}

/**
 * The event "Selling at" should move to by itself (client, round 9 question 3), or null. On an
 * event's first day it moves at the start of the day, or at the opening time when it has hours.
 * It stays put while the current event is still on that day, and it moves to an event only once,
 * so if she picks another one by hand it doesn't jump back (lastAuto).
 */
export function autoSwitchTarget(events: ShopEvent[], currentId: Id | null, now: Date, lastAuto: Id | null | undefined): Id | null {
  const today = dateKey(now);
  const starting = events
    .filter((e) => listed(e) && e.startDate === today && e.id !== currentId && e.id !== lastAuto)
    .filter((e) => {
      const s = eventState(e, now);
      return s?.kind === 'live' || (s?.kind === 'soon' && s.started);
    })
    .sort((a, b) => (a.opens ?? '').localeCompare(b.opens ?? '') || a.name.localeCompare(b.name));
  if (!starting.length) return null;
  const current = events.find((e) => e.id === currentId && !e.deleted);
  if (current && current.id !== ONLINE_EVENT_ID && isOnDay(current, today) && eventState(current, now)?.kind !== 'ended') return null;
  return starting[0].id;
}

const byStart = (a: ShopEvent, b: ShopEvent) => (a.startDate ?? '').localeCompare(b.startDate ?? '') || a.name.localeCompare(b.name);
const lastDay = (e: ShopEvent) => e.endDate ?? e.startDate ?? '';

/**
 * Checkout's event dropdown (round 9 question 1): the "Selling at" event first, then the other
 * events on today, then Online. The order's own event stays in the list when an old order is
 * edited, and so does "Selling at" after midnight; events without dates drop out.
 */
export function checkoutEvents(events: ShopEvent[], today: string, currentId: Id | null, ownId: Id | null): ShopEvent[] {
  const byId = new Map(events.filter((e) => !e.deleted).map((e) => [e.id, e]));
  const ids = [
    currentId,
    ...events.filter((e) => listed(e) && isOnDay(e, today)).sort(byStart).map((e) => e.id),
    ONLINE_EVENT_ID,
    ownId,
  ];
  return ids.filter((id, i): id is Id => !!id && ids.indexOf(id) === i && byId.has(id)).map((id) => byId.get(id)!);
}

/**
 * The event filters of All orders and Reports (round 9b): today's events stay on the row, every
 * other one goes in "Other events": coming up soonest first, then past ones newest first, then
 * any without dates.
 */
export function eventGroups(events: ShopEvent[], today: string): { today: ShopEvent[]; upcoming: ShopEvent[]; past: ShopEvent[] } {
  const all = events.filter(listed);
  return {
    today: all.filter((e) => isOnDay(e, today)).sort(byStart),
    upcoming: all.filter((e) => !!e.startDate && e.startDate > today).sort(byStart),
    past: [
      ...all.filter((e) => !!e.startDate && lastDay(e) < today).sort((a, b) => lastDay(b).localeCompare(lastDay(a)) || a.name.localeCompare(b.name)),
      ...all.filter((e) => !e.startDate).sort((a, b) => a.name.localeCompare(b.name)),
    ],
  };
}

/** "3 PM", "3:30 PM" from "15:00", "15:30". */
export function formatHour(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "3 PM" for a moment, in the device's time. */
export function formatClock(d: Date): string {
  return formatHour(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
}

/** "In 45 min", "In 2 h 10 min". */
function inTime(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return `in ${h} h${m ? ` ${m} min` : ''}`;
}

/** The status in a few words, for the bar and the Events page: "Live until 6 PM", "In 3 days", … */
export function stateLabel(state: EventState, now: Date): string {
  if (state.kind === 'ended') return 'Ended';
  if (state.kind === 'live') return state.until ? `Live until ${formatClock(state.until)}` : 'Live';
  const today = dateKey(now);
  const day = dateKey(state.at);
  const days = daysBetween(today, day);
  const time = state.hours ? ` at ${formatClock(state.at)}` : '';
  if (days === 0) {
    const left = state.at.getTime() - now.getTime();
    return left < 2 * 3_600_000 ? `Opens at ${formatClock(state.at)} · ${inTime(left)}` : `Opens at ${formatClock(state.at)}`;
  }
  if (days === 1) return state.started ? `Back tomorrow${time}` : `Tomorrow${time}`;
  return `In ${days} days`;
}

/** "3 PM – 6 PM" for an event with hours, '' for an all-day one. */
export function hoursLabel(e: Pick<ShopEvent, 'opens' | 'closes'>): string {
  return hasHours(e) ? `${formatHour(e.opens!)} – ${formatHour(e.closes!)}` : '';
}

/**
 * The Events page's line under a status card: "Day 2 of 2 · last day today", "3 days to go",
 * "Opens at 3 PM", "Back tomorrow at 3 PM".
 */
export function stateDetail(state: EventState, now: Date): string {
  if (state.kind === 'ended') return 'Ended';
  if (state.kind === 'live') {
    const day = state.days > 1 ? `Day ${state.day} of ${state.days}${state.day === state.days ? ' · last day today' : ''}` : 'Today only';
    return state.until ? `${day} · until ${formatClock(state.until)}` : day;
  }
  const days = daysBetween(dateKey(now), dateKey(state.at));
  if (days >= 2) return `${days} days to go`;
  return stateLabel(state, now);
}
