import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { eventGroups } from '@/domain/events';
import type { ShopEvent } from '@/domain/types';
import { ONLINE_EVENT_ID } from '@/domain/types';

import { eventDates } from './EventPicker';
import { colors, fonts, radius, touch } from './theme';
import { Icon } from './Icon';
import { Txt } from './Txt';
import { STATUS_TONES } from './EventStatus';

export interface MenuItem {
  value: string;
  label: string;
  detail?: string;
  /** A green dot: the event is on today. */
  live?: boolean;
}
export interface MenuSection {
  title?: string;
  items: MenuItem[];
}

type Anchor = { x: number; y: number; w: number } | null;

/** Opens a list under the pressable it wraps, like Sell's event list (design review 6). */
function useAnchor() {
  const ref = useRef<ComponentRef<typeof Pressable>>(null);
  const [at, setAt] = useState<Anchor>(null);
  const open = () => ref.current?.measureInWindow((x, y, w, h) => setAt({ x, y: y + h, w }));
  return { ref, at, open, close: () => setAt(null) };
}

function Menu({ at, label, sections, value, onPick, onClose, width: wanted }: {
  at: Anchor;
  label: string;
  sections: MenuSection[];
  value: string | null;
  onPick: (value: string) => void;
  onClose: () => void;
  width?: number;
}) {
  const { width, height } = useWindowDimensions();
  const boxWidth = Math.min(wanted ?? 360, width - 32);
  const left = at ? Math.max(16, Math.min(at.x, width - boxWidth - 16)) : 0;
  const top = at ? at.y + 6 : 0;
  return (
    <Modal visible={!!at} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      {at ? (
        <View style={[styles.box, { top, left, width: boxWidth, maxHeight: Math.max(220, height - top - 16) }]} accessibilityViewIsModal>
          <ScrollView style={styles.scroll} accessibilityRole="radiogroup" accessibilityLabel={label}>
            {sections.filter((s) => s.items.length).map((s, i) => (
              <View key={s.title ?? i}>
                {s.title ? <Txt variant="label" style={styles.head}>{s.title}</Txt> : null}
                {s.items.map((o) => {
                  const on = o.value === value;
                  return (
                    <Pressable
                      key={o.value}
                      accessibilityRole="radio"
                      aria-checked={on}
                      onPress={() => { onPick(o.value); onClose(); }}
                      style={({ hovered }) => [styles.option, on ? styles.optionOn : hovered && styles.optionHover]}
                    >
                      <View style={styles.tick}>{on ? <Icon name="checkmark" size={18} color={colors.accent} /> : null}</View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.nameRow}>
                          {o.live ? <View style={styles.liveDot} /> : null}
                          <Txt weight={on ? 'semibold' : 'medium'} color={on ? colors.accent : colors.ink} numberOfLines={1} style={{ flexShrink: 1 }}>{o.label}</Txt>
                        </View>
                        {o.detail ? <Txt variant="small" numberOfLines={1}>{o.detail}</Txt> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </Modal>
  );
}

/**
 * Checkout's event (round 9 question 1): one box showing the picked event, which opens the list
 * of today's events, Online and No event.
 */
export function EventSelect({ label, sections, value, onChange }: { label: string; sections: MenuSection[]; value: string; onChange: (value: string) => void }) {
  const { ref, at, open, close } = useAnchor();
  const picked = sections.flatMap((s) => s.items).find((o) => o.value === value);
  return (
    <>
      <Pressable
        ref={ref}
        accessibilityRole="button"
        aria-expanded={!!at}
        accessibilityLabel={`${label}: ${picked?.label ?? 'No event'}. Change`}
        onPress={open}
        style={({ hovered }) => [styles.select, (hovered || at) && styles.selectHover]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.nameRow}>
            {picked?.live ? <View style={styles.liveDot} /> : null}
            <Txt weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>{picked?.label ?? 'No event'}</Txt>
          </View>
          {picked?.detail ? <Txt variant="small" numberOfLines={1}>{picked.detail}</Txt> : null}
        </View>
        <Icon name="chevron-down" size={18} color={colors.accent} />
      </Pressable>
      <Menu at={at} width={at ? Math.max(at.w, 320) : undefined} label={label} sections={sections} value={value} onPick={onChange} onClose={close} />
    </>
  );
}

/** A filter button like Choice's, optionally with a green dot. */
function Chip({ label, on, live, onPress, children, pressRef, expanded }: {
  label: string;
  on: boolean;
  live?: boolean;
  onPress: () => void;
  children?: ReactNode;
  pressRef?: React.Ref<ComponentRef<typeof Pressable>>;
  expanded?: boolean;
}) {
  return (
    <Pressable
      ref={pressRef}
      accessibilityRole="radio"
      aria-checked={on}
      aria-expanded={expanded}
      onPress={onPress}
      style={({ hovered }) => [styles.chip, on ? styles.chipOn : hovered && styles.chipHover]}
    >
      {live ? <View style={styles.liveDot} /> : null}
      <Txt numberOfLines={1} style={[styles.chipText, on && styles.chipTextOn]}>{label}</Txt>
      {children}
    </Pressable>
  );
}

/**
 * The event filter of All orders and Reports (round 9b): the row keeps a few buttons (All events,
 * today's events with a green dot, Online, No event), and "Other events" opens the rest. An event
 * picked from that list takes the button's place, so it shows what's picked.
 */
export function EventFilter({ label, row, other, value, onChange }: {
  label: string;
  row: MenuItem[];
  other: MenuSection[];
  value: string;
  onChange: (value: string) => void;
}) {
  const { ref, at, open, close } = useAnchor();
  const fromOther = other.flatMap((s) => s.items).find((o) => o.value === value);
  const hasOther = other.some((s) => s.items.length);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {row.map((o) => <Chip key={o.value} label={o.label} live={o.live} on={o.value === value} onPress={() => onChange(o.value)} />)}
      {hasOther ? (
        <Chip label={fromOther?.label ?? 'Other events'} on={!!fromOther} onPress={open} pressRef={ref} expanded={!!at}>
          <Icon name="chevron-down" size={14} color={fromOther ? colors.accent : colors.body} />
        </Chip>
      ) : null}
      <Menu at={at} width={360} label="Other events" sections={other} value={value} onPick={onChange} onClose={close} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    padding: 8,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    boxShadow: '0 12px 32px rgba(31, 26, 28, 0.18)',
  },
  scroll: { flexGrow: 0 },
  head: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 2 },
  option: { minHeight: touch + 8, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderRadius: radius.md },
  optionOn: { backgroundColor: colors.accentSoft },
  optionHover: { backgroundColor: colors.raised },
  tick: { width: 24, alignItems: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: STATUS_TONES.live.dot, flexShrink: 0 },
  select: {
    minHeight: touch + 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    backgroundColor: colors.white,
  },
  selectHover: { borderColor: colors.accent },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    backgroundColor: colors.white,
    maxWidth: '100%',
  },
  chipHover: { borderColor: colors.accent },
  chipOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  chipText: { fontFamily: fonts.semibold, fontSize: 15, flexShrink: 1 },
  chipTextOn: { color: colors.accent },
});

/**
 * The buttons and the Other events list of All orders and Reports (round 9b): today's events and
 * Online on the row, the rest in the list under Coming up and Past events, each with its dates.
 */
export function eventFilterItems(events: ShopEvent[], today: string): { today: MenuItem[]; online: MenuItem | null; other: MenuSection[] } {
  const g = eventGroups(events, today);
  const item = (e: ShopEvent): MenuItem => ({ value: e.id, label: e.name, detail: eventDates(e) });
  const online = events.find((e) => e.id === ONLINE_EVENT_ID && !e.deleted);
  return {
    today: g.today.map((e) => ({ ...item(e), live: true })),
    online: online ? { value: online.id, label: online.name } : null,
    other: [
      { title: 'Coming up', items: g.upcoming.map(item) },
      { title: 'Past events', items: g.past.map(item) },
    ],
  };
}
