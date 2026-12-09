import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { autoSwitchTarget, stateLabel, statusOf, type EventState } from '@/domain/events';
import { useAppState, useLive } from '@/data/hooks';
import { updateSettings } from '@/data/store';

import { colors, radius } from './theme';
import { Txt } from './Txt';
import { useNow } from './useNow';

/** Dot colours (developer, round 9): green on now, amber coming up, grey ended or none. */
export const STATUS_TONES = {
  live: { ink: '#1E5E37', bg: '#D3EEDC', dot: '#22A35A' },
  soon: { ink: '#8A5A00', bg: '#FCE7BE', dot: '#E59A00' },
  done: { ink: '#6B6266', bg: '#F0ECEA', dot: '#A39A9E' },
} as const;
export type Tone = keyof typeof STATUS_TONES;

export function toneOf(state: EventState | null): Tone {
  return state?.kind === 'live' ? 'live' : state?.kind === 'soon' ? 'soon' : 'done';
}

/** A dot, a short tag ("LIVE UNTIL 6 PM") and, when there's room, the event's name. */
export function StatusPill({ tone, tag, name, small }: { tone: Tone; tag: string; name?: string; small?: boolean }) {
  const t = STATUS_TONES[tone];
  return (
    <View style={[styles.pill, small && styles.pillSmall, { backgroundColor: t.bg, borderColor: t.dot + '55' }]}>
      <View style={[styles.dot, { backgroundColor: t.dot }]} />
      <Txt weight="bold" color={t.ink} numberOfLines={1} style={[styles.tag, small && styles.tagSmall]}>{tag.toUpperCase()}</Txt>
      {name ? <Txt weight="semibold" numberOfLines={1} style={[styles.name, small && styles.nameSmall]}>{name}</Txt> : null}
    </View>
  );
}

/**
 * Right of every owner page's title (round 9 question 5): the event on now and the next one, or
 * "No upcoming events". Tapping it opens Events. On a phone only the dots and tags show.
 */
export function EventStatusBar() {
  const events = useLive('events');
  const now = useNow();
  const { width } = useWindowDimensions();
  const s = useMemo(() => statusOf(events, now), [events, now]);
  const compact = width < 700;
  const pills: { key: string; tone: Tone; tag: string; name?: string }[] = [
    ...s.live.slice(0, compact ? 1 : 2).map((x) => ({ key: x.event.id, tone: 'live' as const, tag: stateLabel(x.state, now), name: x.event.name })),
    ...(s.next
      ? [{ key: s.next.event.id, tone: 'soon' as const, tag: stateLabel(s.next.state, now), name: s.next.event.name }]
      : [{ key: 'none', tone: 'done' as const, tag: 'Next', name: 'No upcoming events' }]),
  ].slice(0, compact ? 1 : 3);
  const label = pills.map((p) => `${p.tag}: ${p.name}`).join('. ');
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${label}. Open Events`}
      onPress={() => router.navigate('/events')}
      style={({ hovered }) => [styles.bar, { maxWidth: Math.max(160, width * (compact ? 0.5 : 0.62)) }, hovered && { opacity: 0.85 }]}
    >
      {pills.map((p) => <StatusPill key={p.key} tone={p.tone} tag={p.tag} name={compact && p.tone !== 'done' ? undefined : p.name} small={compact} />)}
    </Pressable>
  );
}

/**
 * Moves "Selling at" to an event on its first day (client, round 9 question 3) and says so for a
 * minute, with Undo. Checks every minute, so an event with hours switches at its opening time.
 */
export function AutoSwitch() {
  const events = useLive('events');
  const currentId = useAppState((s) => s.settings.currentEventId);
  const last = useAppState((s) => s.settings.autoSwitched);
  const now = useNow();
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    const target = autoSwitchTarget(events, currentId, now, last?.id);
    if (target) updateSettings({ currentEventId: target, autoSwitched: { id: target, from: currentId, at: new Date().toISOString() } });
  }, [events, currentId, now, last?.id]);

  const show = !!last && last.id === currentId && last.at !== dismissed && now.getTime() - Date.parse(last.at) < 60_000;
  if (!show || !last) return null;
  const name = events.find((e) => e.id === last.id)?.name ?? '';
  return (
    <View style={styles.toastWrap} pointerEvents="box-none">
      <View style={styles.toast} accessibilityRole="alert">
        <View style={[styles.dot, { backgroundColor: STATUS_TONES.live.dot }]} />
        <Txt color={colors.white} style={{ flexShrink: 1 }}>
          Now selling at <Txt weight="bold" color={colors.white}>{name}</Txt>
        </Txt>
        <Pressable accessibilityRole="button" onPress={() => { updateSettings({ currentEventId: last.from }); setDismissed(last.at); }} style={styles.toastButton}>
          <Txt weight="bold" color="#F7C6D4">Undo</Txt>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setDismissed(last.at)} style={styles.toastButton}>
          <Txt weight="bold" color={colors.white}>OK</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: 16, flexShrink: 1, overflow: 'hidden' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0, paddingHorizontal: 11, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 1 },
  pillSmall: { paddingHorizontal: 9, paddingVertical: 4 },
  dot: { width: 9, height: 9, borderRadius: 5, flexShrink: 0 },
  tag: { fontSize: 12, letterSpacing: 0.4, flexShrink: 0 },
  tagSmall: { fontSize: 11 },
  name: { fontSize: 13, flexShrink: 1, minWidth: 0 },
  nameSmall: { fontSize: 12 },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 24, alignItems: 'center', paddingHorizontal: 16 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 560, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, borderRadius: radius.lg, backgroundColor: colors.ink, boxShadow: '0 10px 30px rgba(31, 26, 28, 0.3)' },
  toastButton: { minHeight: 40, paddingHorizontal: 10, justifyContent: 'center' },
});
