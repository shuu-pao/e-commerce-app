import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { dateKey } from '@/domain/dates';
import { eventState, hasHours, hoursLabel, stateDetail, stateLabel, statusOf } from '@/domain/events';
import { formatPeso } from '@/domain/money';
import { filterOrders, summarize } from '@/domain/reports';
import type { ShopEvent } from '@/domain/types';
import { ONLINE_EVENT_ID } from '@/domain/types';
import { useAppState, useLive } from '@/data/hooks';
import { newId, remove, save, setCurrentEvent } from '@/data/store';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { DateField } from '@/ui/DateField';
import { eventDates } from '@/ui/EventPicker';
import { STATUS_TONES, StatusPill, toneOf, type Tone } from '@/ui/EventStatus';
import { Field } from '@/ui/Field';
import { Card, Screen } from '@/ui/Screen';
import { TimeField } from '@/ui/TimeField';
import { colors, radius } from '@/ui/theme';
import { Txt } from '@/ui/Txt';
import { useNow } from '@/ui/useNow';

/** "Dec 12 – 13 · 3 PM – 6 PM" */
const when = (e: ShopEvent) => [eventDates(e), hoursLabel(e)].filter(Boolean).join(' · ');

interface Draft {
  name: string;
  start: string;
  end: string;
  opens: string;
  closes: string;
}

/** What's wrong with a typed event, or null. */
function problem(d: Draft): string | null {
  if (!d.name.trim()) return 'Type the event name.';
  if (d.end < d.start) return 'The last day is before the first day.';
  if (!!d.opens !== !!d.closes) return 'Fill in both Opens and Closes, or leave both empty for all day.';
  if (d.opens && d.opens === d.closes) return 'Opens and Closes are the same time.';
  return null;
}

const fields = (d: Draft) => ({
  name: d.name.trim(),
  startDate: d.start,
  endDate: d.end,
  opens: d.opens || null,
  closes: d.closes || null,
});

/** Events are added on the iPad on the day; every order goes to the current one until it's changed. */
export default function Events() {
  const events = useLive('events');
  const orders = useAppState((s) => s.db.orders);
  const currentId = useAppState((s) => s.settings.currentEventId);
  const now = useNow();
  const today = dateKey(now);
  const blank: Draft = { name: '', start: today, end: today, opens: '', closes: '' };
  const [draft, setDraft] = useState<Draft>(blank);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; draft: Draft; error: string | null } | null>(null);
  const [removing, setRemoving] = useState<ShopEvent | null>(null);

  const current = events.find((e) => e.id === currentId);
  const status = useMemo(() => statusOf(events, now), [events, now]);
  // "Coming up" is the next event other than the one she's selling at.
  const next = useMemo(() => {
    const soon = events
      .filter((e) => e.id !== currentId && e.id !== ONLINE_EVENT_ID)
      .map((event) => ({ event, state: eventState(event, now) }))
      .filter((x) => x.state?.kind === 'soon')
      .sort((a, b) => (a.state as { at: Date }).at.getTime() - (b.state as { at: Date }).at.getTime());
    return soon[0] ?? null;
  }, [events, currentId, now]);
  const sorted = useMemo(
    () =>
      [...events].sort((a, b) =>
        a.id === ONLINE_EVENT_ID ? -1 : b.id === ONLINE_EVENT_ID ? 1 : (b.startDate ?? '').localeCompare(a.startDate ?? '') || a.name.localeCompare(b.name),
      ),
    [events],
  );

  const set = (patch: Partial<Draft>) => {
    setDraft((d) => {
      const n = { ...d, ...patch };
      if (patch.start && n.end < patch.start) n.end = patch.start;
      return n;
    });
    setError(null);
  };

  const add = (makeCurrent: boolean) => {
    const p = problem(draft);
    if (p) return setError(p);
    const id = newId();
    save('events', { id, ...fields(draft) });
    if (makeCurrent) setCurrentEvent(id);
    setDraft(blank);
    setError(null);
  };

  const currentState = current ? eventState(current, now) : null;
  const currentTone: Tone = current && current.id !== ONLINE_EVENT_ID ? toneOf(currentState) : 'done';
  const live = currentState?.kind === 'live';

  return (
    <Screen maxWidth={900}>
      <View style={styles.cards}>
        <StatusCard
          tone={current ? (current.id === ONLINE_EVENT_ID ? 'done' : currentTone) : 'done'}
          title={live ? 'Happening now' : 'Now selling at'}
        >
          <Txt variant="heading">{current ? current.name : 'No event chosen'}</Txt>
          {current ? (
            <>
              {when(current) ? <Txt color={colors.body}>{when(current)}</Txt> : null}
              {currentState ? <Txt weight="semibold" color={STATUS_TONES[currentTone].ink}>{stateDetail(currentState, now)}</Txt> : null}
              <Txt variant="small">New orders go to this event until you change it.</Txt>
              <Button label="Stop selling at this event" variant="ghost" onPress={() => setCurrentEvent(null)} style={styles.inline} />
            </>
          ) : (
            <Txt color={colors.body}>Pick an event below, or add today’s.</Txt>
          )}
        </StatusCard>
        <StatusCard tone={next ? 'soon' : 'done'} title={next ? 'Coming up' : 'Next'}>
          {next && next.state ? (
            <>
              <Txt variant="heading">{next.event.name}</Txt>
              <Txt color={colors.body}>{when(next.event)}</Txt>
              <Txt weight="semibold" color={STATUS_TONES.soon.ink}>{stateDetail(next.state, now)}</Txt>
              <Txt variant="small">“Selling at” moves to it by itself {hasHours(next.event) ? 'when it opens on its first day' : 'on its first day'}.</Txt>
            </>
          ) : (
            <>
              <Txt variant="heading">No upcoming events</Txt>
              <Txt color={colors.body}>Add your next one below.</Txt>
            </>
          )}
        </StatusCard>
      </View>
      {status.live.length > 1 ? (
        <Txt variant="small">On today too: {status.live.filter((x) => x.event.id !== currentId).map((x) => x.event.name).join(', ')}</Txt>
      ) : null}

      <Card>
        <Txt variant="heading">Add an event</Txt>
        <EventForm draft={draft} onChange={set} error={error} />
        <View style={styles.buttons}>
          <Button label="Add and sell here now" onPress={() => add(true)} />
          <Button label="Add for later" variant="outline" onPress={() => add(false)} />
        </View>
      </Card>

      <Card style={styles.list}>
        {sorted.map((e) => {
          const s = summarize(filterOrders(Object.values(orders), { eventId: e.id, sales: true }));
          const isCurrent = e.id === currentId;
          const fixed = e.id === ONLINE_EVENT_ID;
          const state = eventState(e, now);
          if (editing?.id === e.id) {
            const d = editing.draft;
            const change = (patch: Partial<Draft>) => {
              const n = { ...d, ...patch };
              if (patch.start && n.end < patch.start) n.end = patch.start;
              setEditing({ id: e.id, draft: n, error: null });
            };
            const saveEdit = () => {
              const p = problem(d);
              if (p) return setEditing({ ...editing, error: p });
              save('events', { ...e, ...fields(d) });
              setEditing(null);
            };
            return (
              <View key={e.id} style={styles.editRow}>
                <EventForm draft={d} onChange={change} error={editing.error} autoFocus />
                <View style={styles.buttons}>
                  <Button label="Save" onPress={saveEdit} />
                  <Button label="Cancel" variant="ghost" onPress={() => setEditing(null)} />
                </View>
              </View>
            );
          }
          return (
            <View key={e.id} style={styles.row}>
              <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
                <View style={styles.nameRow}>
                  <Txt weight="semibold">{e.name}</Txt>
                  {state ? <StatusPill tone={toneOf(state)} tag={stateLabel(state, now)} small /> : null}
                </View>
                <Txt variant="small">{[when(e), `${s.orders} ${s.orders === 1 ? 'order' : 'orders'}`, formatPeso(s.sales)].filter(Boolean).join(' · ')}</Txt>
              </View>
              {isCurrent ? (
                <Txt style={styles.pill}>Current</Txt>
              ) : (
                <Button label="Sell here" variant="ghost" accessibilityLabel={`Set ${e.name} as current`} onPress={() => setCurrentEvent(e.id)} />
              )}
              {!fixed ? (
                <Button
                  label="Edit"
                  variant="ghost"
                  accessibilityLabel={`Edit ${e.name}`}
                  onPress={() => setEditing({ id: e.id, error: null, draft: { name: e.name, start: e.startDate ?? today, end: e.endDate ?? e.startDate ?? today, opens: e.opens ?? '', closes: e.closes ?? '' } })}
                />
              ) : null}
              {!fixed && !s.orders ? <Button label="Delete" variant="ghost" accessibilityLabel={`Delete ${e.name}`} onPress={() => setRemoving(e)} /> : null}
            </View>
          );
        })}
      </Card>

      <ConfirmDialog
        visible={!!removing}
        title={removing ? `Delete ${removing.name}?` : 'Delete event?'}
        message="It has no orders, so nothing else changes."
        confirmLabel="Delete"
        cancelLabel="Keep event"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) {
            remove('events', removing.id);
            if (removing.id === currentId) setCurrentEvent(null);
          }
          setRemoving(null);
        }}
      />
    </Screen>
  );
}

/** Name, First and Last day, and the optional opening hours (round 9 question 6). */
function EventForm({ draft, onChange, error, autoFocus }: { draft: Draft; onChange: (patch: Partial<Draft>) => void; error: string | null; autoFocus?: boolean }) {
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.form}>
        <Field label="Event name" value={draft.name} onChangeText={(name) => onChange({ name })} placeholder="e.g. Christmas Bazaar" autoFocus={autoFocus} style={{ flexGrow: 2, flexBasis: 240 }} />
        <View style={styles.date}><DateField label="First day" value={draft.start} onChange={(start) => onChange({ start })} /></View>
        <View style={styles.date}><DateField label="Last day" value={draft.end} onChange={(end) => onChange({ end })} /></View>
      </View>
      <View style={{ gap: 6 }}>
        <Txt weight="semibold" style={{ fontSize: 14 }}>Opening hours</Txt>
        <View style={styles.form}>
          <View style={styles.time}><TimeField label="Opens" value={draft.opens} onChange={(opens) => onChange({ opens })} /></View>
          <View style={styles.time}><TimeField label="Closes" value={draft.closes} onChange={(closes) => onChange({ closes })} /></View>
        </View>
        <Txt variant="small">The same hours each day. Leave empty for all day.</Txt>
      </View>
      {error ? <Txt variant="small" color={colors.accent} weight="semibold">{error}</Txt> : null}
    </View>
  );
}

function StatusCard({ tone, title, children }: { tone: Tone; title: string; children: ReactNode }) {
  const t = STATUS_TONES[tone];
  return (
    <View style={[styles.card, { backgroundColor: t.bg + '80', borderColor: t.dot + '66' }]}>
      <View style={styles.cardHead}>
        <View style={[styles.dot, { backgroundColor: t.dot }]} />
        <Txt variant="label" color={t.ink}>{title}</Txt>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  card: { flexGrow: 1, flexBasis: 300, gap: 4, padding: 18, borderRadius: radius.lg, borderWidth: 1 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  inline: { alignSelf: 'flex-start', marginLeft: -8 },
  form: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  date: { width: 180 },
  time: { width: 150 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  list: { gap: 0, paddingVertical: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 64, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  editRow: { gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.accentSoft, color: colors.accent, fontSize: 13, overflow: 'hidden' },
});
