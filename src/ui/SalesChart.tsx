import { type ComponentRef, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { addDays, addMonths, formatDay, keyToDate, monthStart, weekStart } from '@/domain/dates';
import { byDay, pcs } from '@/domain/reports';
import type { Order } from '@/domain/types';

import { pressedState } from './a11y';
import { colors, radius } from './theme';
import { Txt } from './Txt';

export type ChartPeriod = 'day' | 'week' | 'month';
type Measure = 'pesos' | 'pieces';

const PERIODS: { id: ChartPeriod; label: string }[] = [
  { id: 'day', label: 'Daily' },
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' },
];
const MEASURES: { id: Measure; label: string }[] = [
  { id: 'pesos', label: '₱' },
  { id: 'pieces', label: 'Pieces' },
];
/** How far back each view goes, and how wide each column is. */
const SPAN: Record<ChartPeriod, { count: number; slot: number }> = {
  day: { count: 60, slot: 30 },
  week: { count: 26, slot: 52 },
  month: { count: 12, slot: 52 },
};
const HEIGHT = 150;
const AXIS = 46;
const GRID = [1, 0.75, 0.5, 0.25, 0];
const short = new Intl.DateTimeFormat('en-PH', { month: 'short' });
const shortDay = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' });
const weekday = new Intl.DateTimeFormat('en-PH', { weekday: 'short' });
const longMonth = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' });

interface Point { key: string; sales: number; orders: number; pieces: number }

/** Rounds up to 1, 2 or 5 times a power of ten, so the gridlines land on round numbers. */
export function niceMax(value: number, floor: number): number {
  const v = Math.max(floor, value);
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].find((m) => m * p >= v)! * p;
}

function compactPeso(pesos: number): string {
  if (pesos >= 1000) return `₱${(pesos / 1000).toLocaleString('en-PH', { maximumFractionDigits: 1 })}k`;
  return `₱${pesos.toLocaleString('en-PH')}`;
}

function formatFull(cents: number): string {
  return `₱${(cents / 100).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;
}

/**
 * Sales over time (client, round 8): Daily, Weekly or Monthly, in pesos or pieces. Newest on the right;
 * older columns are a swipe to the left. The Y axis stays put while the columns scroll. While Home hides
 * its amounts the columns stay, but every peso figure is masked (pieces are never hidden on Home).
 */
export function SalesChart({ orders, today, shown, hidden }: { orders: Order[]; today: string; shown: boolean; hidden: string }) {
  const [period, setPeriod] = useState<ChartPeriod>('day');
  const [measure, setMeasure] = useState<Measure>('pesos');
  const [picked, setPicked] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const points = useMemo<Point[]>(() => {
    const keyOf = (day: string) => (period === 'day' ? day : period === 'week' ? weekStart(day) : monthStart(day));
    const sums = new Map<string, Point>();
    for (const d of byDay(orders)) {
      const k = keyOf(d.day);
      const p = sums.get(k) ?? { key: k, sales: 0, orders: 0, pieces: 0 };
      p.sales += d.sales;
      p.orders += d.orders;
      p.pieces += d.pieces;
      sums.set(k, p);
    }
    const last = keyOf(today);
    const { count } = SPAN[period];
    return Array.from({ length: count }, (_, i) => {
      const back = count - 1 - i;
      const k = period === 'day' ? addDays(last, -back) : period === 'week' ? addDays(last, -7 * back) : addMonths(last, -back);
      return sums.get(k) ?? { key: k, sales: 0, orders: 0, pieces: 0 };
    });
  }, [orders, period, today]);

  const pesos = measure === 'pesos';
  const value = (p: Point) => (pesos ? p.sales / 100 : p.pieces);
  const current = points[points.length - 1];
  const sel = points.find((p) => p.key === picked) ?? current;
  const max = niceMax(Math.max(...points.map(value)), pesos ? 100 : 4);
  const { slot } = SPAN[period];
  const amount = (p: Point) => (pesos ? (shown ? formatFull(p.sales) : hidden) : pcs(p.pieces));
  const axisLabel = (g: number) => (g === 0 ? '0' : !pesos ? String(max * g) : shown ? compactPeso(max * g) : '••••');

  const label = (p: Point) =>
    period === 'day'
      ? p.key === today ? 'Today' : formatDay(p.key)
      : period === 'week'
      ? p.key === current.key ? 'This week' : `Week of ${shortDay.format(keyToDate(p.key))}`
      : p.key === current.key ? 'This month' : longMonth.format(keyToDate(p.key));
  const tick = (p: Point, i: number) => {
    const d = keyToDate(p.key);
    if (period === 'day') return { top: d.getDate() === 1 || i === 0 ? `${short.format(d)} ${d.getDate()}` : String(d.getDate()), under: weekday.format(d).slice(0, 2) };
    if (period === 'week') return { top: shortDay.format(d), under: '' };
    return { top: short.format(d), under: d.getMonth() === 0 || i === 0 ? String(d.getFullYear()) : '' };
  };
  const unit = period === 'day' ? 'days' : period === 'week' ? 'weeks' : 'months';

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Txt variant="heading" style={styles.title}>Sales</Txt>
        <Segmented options={MEASURES} value={measure} onChange={setMeasure} label="Count" />
      </View>
      <Segmented options={PERIODS} value={period} onChange={(p) => { setPeriod(p); setPicked(null); }} label="Period" grow />
      <Txt color={colors.body} accessibilityLiveRegion="polite">
        <Txt weight="semibold" color={colors.ink}>{label(sel)}</Txt>
        {`  ·  ${amount(sel)}  ·  ${sel.orders} ${sel.orders === 1 ? 'order' : 'orders'}`}
      </Txt>

      <View style={styles.chart}>
        <View style={styles.axis}>
          {GRID.map((g) => (
            <Txt key={g} variant="small" style={[styles.axisLabel, { top: (1 - g) * HEIGHT - 8 }]}>{axisLabel(g)}</Txt>
          ))}
        </View>
        {/* Opens scrolled to the right end, so today (or this week, this month) is in view. */}
        <ScrollView ref={scroll} horizontal onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })} style={styles.scroll}>
          <View>
            <View style={[styles.plot, { width: points.length * slot }]}>
              {GRID.map((g) => (
                <View key={g} style={[styles.gridLine, { top: (1 - g) * HEIGHT }, g === 0 && styles.baseLine]} />
              ))}
              {points.map((p) => {
                const v = value(p);
                const on = p.key === sel.key;
                return (
                  <Pressable key={p.key} accessibilityRole="button" accessibilityLabel={`${label(p)}: ${amount(p)}`} {...pressedState(on)} onPress={() => setPicked(p.key)} style={[styles.slot, { width: slot }]}>
                    <View style={[styles.bar, { height: v > 0 ? Math.max(3, (v / max) * HEIGHT) : 0, width: Math.min(26, slot - 10) }, on && styles.barOn]} />
                  </Pressable>
                );
              })}
            </View>
            <View style={[styles.ticks, { width: points.length * slot }]}>
              {points.map((p, i) => {
                const t = tick(p, i);
                const on = p.key === sel.key;
                return (
                  <View key={p.key} style={{ width: slot, alignItems: 'center' }}>
                    <Txt variant="small" numberOfLines={1} weight={on ? 'bold' : undefined} color={on ? colors.ink : colors.muted} style={styles.tickText}>{t.top}</Txt>
                    <Txt variant="small" color={colors.muted} style={styles.tickText}>{t.under || ' '}</Txt>
                  </View>
                );
              })}
            </View>
          </View>
        </ScrollView>
      </View>
      <Txt variant="small">Tap a column to see its total. Swipe left for earlier {unit}.</Txt>
    </View>
  );
}

function Segmented<T extends string>({ options, value, onChange, label, grow }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; grow?: boolean }) {
  return (
    <View style={[styles.seg, grow && styles.segGrow]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable key={o.id} accessibilityRole="radio" aria-checked={on} onPress={() => onChange(o.id)} style={[styles.segItem, grow && styles.segItemGrow, on && styles.segOn]}>
            <Txt weight="semibold" color={on ? colors.white : colors.body} style={styles.segText}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1 },
  seg: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: radius.pill, backgroundColor: colors.raised, alignSelf: 'flex-start' },
  segGrow: { alignSelf: 'stretch' },
  segItem: { minHeight: 36, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  segItemGrow: { flex: 1, paddingHorizontal: 8 },
  segOn: { backgroundColor: colors.accent },
  segText: { fontSize: 14 },
  chart: { flexDirection: 'row' },
  scroll: { flex: 1 },
  axis: { width: AXIS, height: HEIGHT },
  axisLabel: { position: 'absolute', right: 8, fontSize: 11, lineHeight: 16, fontVariant: ['tabular-nums'] },
  plot: { height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end' },
  gridLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.line },
  baseLine: { backgroundColor: colors.lineStrong },
  slot: { height: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: '#D9A3B6' },
  barOn: { backgroundColor: colors.accent },
  ticks: { flexDirection: 'row', paddingTop: 6 },
  tickText: { fontSize: 11, lineHeight: 14 },
});
