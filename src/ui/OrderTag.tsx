import { Pressable, StyleSheet, View } from 'react-native';

import { ORDER_TAGS, tagInfo } from '@/domain/tags';
import type { OrderTag } from '@/domain/types';

import { pressedState } from './a11y';
import { Icon } from './Icon';
import { colors, radius, touch } from './theme';
import { Txt } from './Txt';

/** Order tags (round 11): waiting amber, still to hand over berry, done green with a check. */
const STAGE_COLORS = {
  wait: { bg: colors.warnBg, ink: colors.warnInk, dot: '#D98E04' },
  todo: { bg: colors.accentSoft, ink: colors.accent, dot: colors.accent },
  done: { bg: colors.okBg, ink: colors.okInk, dot: '#2F8F55' },
} as const;

/** The small tag under the buyer in All orders. Nothing for an order without one. */
export function TagChip({ tag }: { tag: OrderTag | undefined }) {
  const info = tagInfo(tag);
  if (!info) return null;
  const c = STAGE_COLORS[info.stage];
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      {info.stage === 'done' ? <Icon name="checkmark" size={13} color={c.ink} /> : <View style={[styles.dot, { backgroundColor: c.dot }]} />}
      <Txt weight="semibold" numberOfLines={1} style={styles.chipText} color={c.ink}>{info.label}</Txt>
    </View>
  );
}

/** The order page's tag buttons: tap one to pick it, tap the picked one again to take the tag off. */
export function TagPicker({ value, onChange }: { value: OrderTag | undefined; onChange: (tag: OrderTag | null) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Tag" style={styles.row}>
      {ORDER_TAGS.map((t) => {
        const on = t.value === value;
        return (
          <Pressable
            key={t.value}
            accessibilityRole="radio"
            aria-checked={on}
            onPress={() => onChange(on ? null : t.value)}
            style={({ hovered }) => [styles.option, on ? styles.optionOn : hovered && styles.optionHover]}
          >
            {on ? <Icon name="checkmark" size={16} color={colors.accent} /> : null}
            <Txt weight="semibold" style={styles.optionText} color={on ? colors.accent : colors.ink}>{t.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** All orders' tag filter: All tags, then each tag some order has, with how many. */
export function TagFilter({ counts, value, onChange }: { counts: { tag: OrderTag; label: string; count: number }[]; value: OrderTag | null; onChange: (tag: OrderTag | null) => void }) {
  const items = value && !counts.some((c) => c.tag === value) ? [...counts, { tag: value, label: tagInfo(value)?.label ?? value, count: 0 }] : counts;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Tag" style={styles.row}>
      <FilterChip label="All tags" on={!value} onPress={() => onChange(null)} />
      {items.map((c) => (
        <FilterChip key={c.tag} tag={c.tag} label={c.label} count={c.count} on={value === c.tag} onPress={() => onChange(value === c.tag ? null : c.tag)} />
      ))}
    </View>
  );
}

function FilterChip({ label, tag, count, on, onPress }: { label: string; tag?: OrderTag; count?: number; on: boolean; onPress: () => void }) {
  const info = tagInfo(tag);
  return (
    <Pressable
      accessibilityRole="button"
      {...pressedState(on)}
      onPress={onPress}
      style={({ hovered }) => [styles.filter, on ? styles.optionOn : hovered && styles.optionHover]}
    >
      {info ? <View style={[styles.dot, { backgroundColor: STAGE_COLORS[info.stage].dot }]} /> : null}
      <Txt weight="semibold" color={on ? colors.accent : colors.ink}>{label}</Txt>
      {count !== undefined ? <Txt color={colors.muted}>{count}</Txt> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 2, borderRadius: radius.pill, alignSelf: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontSize: 12.5, lineHeight: 17 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: touch, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.lineStrong, backgroundColor: colors.white },
  optionOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  optionHover: { borderColor: colors.accent },
  optionText: { fontSize: 15 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: touch, paddingHorizontal: 13, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.lineStrong, backgroundColor: colors.white },
});
