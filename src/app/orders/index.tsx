import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { daysOverdue, formatOrderNumber, totals, unpaidFirst, unpaidNote } from '@/domain/checkout';
import { ordersToCsv } from '@/domain/csv';
import { addDays, dateKey, formatDateTime, formatDay, formatRange, formatTime } from '@/domain/dates';
import { eventDays } from '@/domain/events';
import { formatPeso } from '@/domain/money';
import { byPayment, filterOrders, summarize } from '@/domain/reports';
import { matchesOrder } from '@/domain/search';
import { tagCounts, tagInfo } from '@/domain/tags';
import type { Order, OrderTag, PaymentMethod } from '@/domain/types';
import { paymentLabel } from '@/domain/types';
import { useAppState, useEventName, useLive } from '@/data/hooks';
import { syncEnabled } from '@/data/sync';
import { downloadText } from '@/lib/download';
import { Button } from '@/ui/Button';
import { Choice } from '@/ui/Choice';
import { DateField } from '@/ui/DateField';
import { EventFilter, eventFilterItems } from '@/ui/EventMenu';
import { Icon } from '@/ui/Icon';
import { pressedState } from '@/ui/a11y';
import { PAY_COLORS, PayChip } from '@/ui/PayChip';
import { TagChip, TagFilter } from '@/ui/OrderTag';
import { Empty } from '@/ui/Screen';
import { MENU_WIDTH } from '@/ui/Sidebar';
import { RowsSkeleton, useFirstDownload } from '@/ui/Skeleton';
import { colors, fonts, radius, touch, WIDE } from '@/ui/theme';
import { Txt } from '@/ui/Txt';

const shortDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' });

/** Event filter values besides the events' own ids (which are UUIDs, so these can't clash). */
const ALL_EVENTS = 'all';
const NO_EVENT = 'none';

export default function Orders() {
  const orders = useAppState((s) => s.db.orders);
  const outbox = useAppState((s) => s.outbox);
  const events = useLive('events');
  const eventName = useEventName();
  const today = dateKey(new Date());
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [eventId, setEventId] = useState<string>(ALL_EVENTS);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // Tapping a payment total shows only the orders paid that way, to match QR payments after an event (round 8).
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  // Round 11: tapping a tag shows only the orders with it.
  const [tag, setTag] = useState<OrderTag | null>(null);
  // On a phone the filters fold into one row of small buttons (design review 11); these open them.
  const [open, setOpen] = useState<'dates' | 'event' | 'tag' | null>(null);
  const firstDownload = useFirstDownload();
  const { width } = useWindowDimensions();
  const table = (width >= WIDE ? width - MENU_WIDTH : width) >= 760;

  // Orders not paid yet stay on top whatever the dates, so none are forgotten (client, round 7).
  // A search looks through every date: the order being looked for may be an old one.
  const searching = !!query.trim();
  const [unpaid, paid] = useMemo(() => {
    const event = eventId === ALL_EVENTS ? undefined : eventId === NO_EVENT ? null : eventId;
    const all = Object.values(orders);
    const found = (o: Order) => matchesOrder(o, query);
    return [
      unpaidFirst(all).filter((o) => (event === undefined || o.eventId === event) && found(o)),
      (searching ? filterOrders(all, { eventId: event }) : filterOrders(all, { range: { from, to }, eventId: event })).filter((o) => !o.notPaid && found(o)),
    ];
  }, [orders, from, to, eventId, query, searching]);
  const byMethod = useMemo(() => byPayment(paid), [paid]);
  const listed = useMemo(() => (method ? paid.filter((o) => o.payments.some((p) => p.method === method)) : [...unpaid, ...paid]), [unpaid, paid, method]);
  const counts = useMemo(() => tagCounts(listed), [listed]);
  const shown = useMemo(() => (tag ? listed.filter((o) => o.tag === tag) : listed), [listed, tag]);
  // The tag row shows once some order in the list has a tag (event sales usually have none).
  const tagRow = counts.length > 0 || tag !== null;
  const s = summarize(paid);
  const owed = summarize(unpaid);

  const download = () => {
    const ok = downloadText(`caracebu-orders-${from}-to-${to}.csv`, ordersToCsv(shown, eventName));
    if (!ok) setNotice('Downloading works in the web app. Open the shop in Safari or Chrome to download.');
  };

  // Round 9b: All events, today's events, Online and No event on the row; the rest under Other events.
  const items = useMemo(() => eventFilterItems(events, today), [events, today]);
  const row = [
    { value: ALL_EVENTS, label: 'All events' },
    ...items.today,
    ...(items.online ? [items.online] : []),
    { value: NO_EVENT, label: 'No event' },
  ];
  const picked = events.find((e) => e.id === eventId);
  const days = picked ? eventDays(picked) : [];
  const eventLabel = eventId === ALL_EVENTS ? 'All events' : eventId === NO_EVENT ? 'No event' : (picked?.name ?? 'All events');
  // Tapping an event shows its days (her own idea, round 9 question 5); All events goes back to the last 7 days.
  const pickEvent = (v: string) => {
    setEventId(v);
    const e = events.find((x) => x.id === v);
    const d = e ? eventDays(e) : [];
    if (d.length) {
      setFrom(d[0]);
      setTo(d[d.length - 1]);
    } else if (v === ALL_EVENTS) {
      setFrom(addDays(today, -6));
      setTo(today);
    }
  };
  const ALL_DAYS = 'all';
  const dayValue = days.length && from === days[0] && to === days[days.length - 1] ? ALL_DAYS : from === to && days.includes(from) ? from : null;
  const dayRow = days.length > 1 ? (
    <Choice
      label="Day"
      options={[{ value: ALL_DAYS, label: 'All days' }, ...days.map((d, i) => ({ value: d, label: `Day ${i + 1} · ${formatDay(d)}` }))]}
      value={dayValue}
      onChange={(v) => {
        if (v === ALL_DAYS) { setFrom(days[0]); setTo(days[days.length - 1]); }
        else { setFrom(v); setTo(v); }
      }}
    />
  ) : null;
  const eventFilter = <EventFilter label="Event" row={row} other={items.other} value={eventId} onChange={pickEvent} />;

  return (
    <FlatList
      data={shown}
      keyExtractor={(o) => o.id}
      style={{ backgroundColor: colors.white }}
      contentContainerStyle={styles.page}
      ListHeaderComponent={
        <View style={styles.head}>
          <View style={styles.search}>
            <Icon name="search" size={18} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Order number, buyer or note"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Search orders by number, buyer or note"
              autoCorrect={false}
              style={styles.searchInput}
            />
            {query ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery('')} style={styles.clear}>
                <Icon name="close-circle" size={20} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
          {table ? (
            <>
              <View style={styles.filters}>
                <View style={styles.date}><DateField label="From" value={from} onChange={setFrom} /></View>
                <View style={styles.date}><DateField label="To" value={to} onChange={setTo} /></View>
                <Button label="Download to Excel" variant="outline" icon="download-outline" onPress={download} disabled={!shown.length} style={styles.download} />
              </View>
              {eventFilter}
              {dayRow}
              {tagRow ? <TagFilter counts={counts} value={tag} onChange={setTag} /> : null}
            </>
          ) : (
            <>
              <View style={styles.compact}>
                <SmallFilter label={formatRange(from, to, today)} open={open === 'dates'} onPress={() => setOpen(open === 'dates' ? null : 'dates')} />
                <SmallFilter label={eventLabel} open={open === 'event'} onPress={() => setOpen(open === 'event' ? null : 'event')} />
                {/* Tags as a round button: a third named filter doesn't fit a phone's row (round 11). */}
                {tagRow ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={tag ? `Tag: ${tagInfo(tag)?.label}` : 'Tags'}
                    aria-expanded={open === 'tag'}
                    onPress={() => setOpen(open === 'tag' ? null : 'tag')}
                    style={({ hovered }) => [styles.iconButton, styles.tagButton, tag ? styles.tagButtonOn : open === 'tag' ? styles.smallOpen : hovered && styles.smallHover]}
                  >
                    <Icon name="pricetag-outline" size={19} color={tag ? colors.white : colors.accent} />
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Download to Excel"
                  disabled={!shown.length}
                  onPress={download}
                  style={({ hovered }) => [styles.iconButton, tagRow && { marginLeft: 0 }, hovered && styles.smallHover, !shown.length && { opacity: 0.4 }]}
                >
                  <Icon name="download-outline" size={20} color={colors.accent} />
                </Pressable>
              </View>
              {open === 'dates' ? (
                <View style={styles.filters}>
                  <View style={styles.dateHalf}><DateField label="From" value={from} onChange={setFrom} /></View>
                  <View style={styles.dateHalf}><DateField label="To" value={to} onChange={setTo} /></View>
                </View>
              ) : open === 'event' ? (
                <EventFilter label="Event" row={row} other={items.other} value={eventId} onChange={(v) => { pickEvent(v); setOpen(null); }} />
              ) : open === 'tag' && tagRow ? (
                <TagFilter counts={counts} value={tag} onChange={(v) => { setTag(v); setOpen(null); }} />
              ) : null}
              {open !== 'dates' ? dayRow : null}
            </>
          )}
          {notice ? <Txt color={colors.accent}>{notice}</Txt> : null}
          {searching ? <Txt variant="small">Searching every date{eventId === ALL_EVENTS ? '' : ' of this event'}.</Txt> : null}
          <Txt color={colors.body}>
            {s.orders} paid {s.orders === 1 ? 'order' : 'orders'} · {s.pieces} {s.pieces === 1 ? 'piece' : 'pieces'} · <Txt weight="bold">{formatPeso(s.sales)}</Txt>
            {owed.orders ? <Txt color={colors.accent} weight="semibold">{`  ·  ${owed.orders} not paid yet (${formatPeso(owed.sales)})`}</Txt> : null}
          </Txt>
          {byMethod.length ? (
            <View style={styles.payTotals}>
              {byMethod.map((m) => {
                const on = method === m.method;
                const c = PAY_COLORS[m.method];
                const n = paid.filter((o) => o.payments.some((p) => p.method === m.method)).length;
                return (
                  <Pressable
                    key={m.method}
                    accessibilityRole="button"
                    {...pressedState(on)}
                    onPress={() => setMethod(on ? null : m.method)}
                    style={({ hovered }) => [styles.payTotal, { borderColor: on ? c.dot : colors.line, backgroundColor: on ? c.bg : hovered ? colors.surface : colors.white }]}
                  >
                    <View style={styles.payTotalHead}>
                      <View style={[styles.payDot, { backgroundColor: c.dot }]} />
                      <Txt weight="semibold" color={c.ink}>{paymentLabel(m.method)}</Txt>
                    </View>
                    <Txt weight="bold" style={styles.payAmount}>{formatPeso(m.amount)}</Txt>
                    <Txt variant="small">{n} {n === 1 ? 'order' : 'orders'}</Txt>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {method ? <Txt variant="small">Showing only orders paid by {paymentLabel(method)}. Tap it again to show all.</Txt> : null}
          {tag ? <Txt variant="small">Showing only orders tagged {tagInfo(tag)?.label}. Tap it again to show all.</Txt> : null}
          {table && shown.length ? (
            <View style={[styles.row, styles.headRow]}>
              <Txt variant="label" style={styles.cNo}>Order</Txt>
              <Txt variant="label" style={styles.cBuyer}>Buyer</Txt>
              <Txt variant="label" style={styles.cWhen}>Date & time</Txt>
              <Txt variant="label" style={styles.cItems}>Items</Txt>
              <Txt variant="label" style={styles.cPay}>Payment</Txt>
              <Txt variant="label" style={styles.cNote}>Notes</Txt>
              <Txt variant="label" numberOfLines={1} style={styles.cDisc}>Discount</Txt>
              <Txt variant="label" style={styles.cTotal}>Total</Txt>
              <View style={styles.cArrow} />
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={firstDownload ? <RowsSkeleton /> : <Empty title="No orders" message={searching ? `No orders match "${query.trim()}".` : tag ? `No orders tagged ${tagInfo(tag)?.label} on these dates.` : 'No orders match these dates and event.'} />}
      renderItem={({ item }) => <OrderRow order={item} table={table} today={today} unsynced={syncEnabled && !!outbox[`orders/${item.id}`]} eventName={eventName(item.eventId)} />}
    />
  );
}

/** One of the phone's small filter buttons: what's picked now, and a ▾ that opens the choice. */
function SmallFilter({ label, open, onPress }: { label: string; open: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      aria-expanded={open}
      onPress={onPress}
      style={({ hovered }) => [styles.small, open ? styles.smallOpen : hovered && styles.smallHover]}
    >
      <Txt weight="semibold" numberOfLines={1} style={styles.smallText} color={open ? colors.accent : colors.ink}>{label}</Txt>
      <Icon name="chevron-down" size={14} color={open ? colors.accent : colors.body} />
    </Pressable>
  );
}

function OrderRow({ order, table, today, unsynced, eventName }: { order: Order; table: boolean; today: string; unsynced: boolean; eventName: string }) {
  const t = totals(order);
  const chips = order.notPaid ? (
    <Txt color={colors.accent} weight="semibold">Not paid</Txt>
  ) : (
    order.payments.map((p, i) => <PayChip key={i} method={p.method} />)
  );
  const late = order.notPaid && daysOverdue(order, today) > 0;
  const disc = t.discount ? (order.discount.kind === 'percent' ? `${order.discount.percent}%` : formatPeso(t.discount)) : '—';
  const open = () => router.push({ pathname: '/orders/[id]', params: { id: order.id } });
  const no = (
    <View style={[table && styles.cNo, styles.noCell]}>
      <Txt weight="bold">{formatOrderNumber(order.number)}</Txt>
      {unsynced ? <Txt style={styles.pill}>Not synced</Txt> : null}
    </View>
  );
  const due = order.notPaid ? (
    <Txt weight="semibold" style={[styles.duePill, late && styles.latePill]}>{unpaidNote(order, today)}</Txt>
  ) : null;
  if (table) {
    return (
      <Pressable accessibilityRole="link" accessibilityLabel={`Order ${formatOrderNumber(order.number)}, ${formatPeso(t.total)}`} onPress={open} style={({ hovered }) => [styles.row, hovered && styles.hover]}>
        {no}
        <View style={[styles.cBuyer, styles.buyerCell]}>
          <Txt numberOfLines={1} color={order.buyer?.name ? colors.ink : colors.muted}>{order.buyer?.name || '—'}</Txt>
          <TagChip tag={order.tag} />
        </View>
        <View style={[styles.cWhen, styles.whenCell]}>
          <Txt color={colors.body}>{shortDate.format(new Date(order.createdAt))}</Txt>
          <Txt variant="small">{formatTime(order.createdAt)}</Txt>
          {due}
        </View>
        <Txt style={styles.cItems}>{t.pieces}</Txt>
        <View style={[styles.cPay, styles.payCell]}>{chips}</View>
        <Txt style={styles.cNote} numberOfLines={2} variant="small" color={order.note ? colors.body : colors.muted}>{order.note || '—'}</Txt>
        <Txt color={colors.body} style={styles.cDisc}>{disc}</Txt>
        <Txt weight="semibold" style={styles.cTotal}>{formatPeso(t.total)}</Txt>
        <Icon name="chevron-forward" size={18} color={colors.muted} style={styles.cArrow} />
      </Pressable>
    );
  }
  return (
    <Pressable accessibilityRole="link" onPress={open} style={({ hovered }) => [styles.card, hovered && styles.hover]}>
      <View style={styles.cardTop}>
        <View style={styles.cardNo}>
          {no}
          {order.buyer?.name ? <Txt weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>· {order.buyer.name}</Txt> : null}
        </View>
        <Txt weight="bold">{formatPeso(t.total)}</Txt>
        <Icon name="chevron-forward" size={18} color={colors.muted} />
      </View>
      {due ? <View style={styles.dueRow}>{due}</View> : null}
      <Txt variant="small">{formatDateTime(order.createdAt)} · {eventName}</Txt>
      <View style={styles.cardPay}>
        <TagChip tag={order.tag} />
        {chips}
        <Txt variant="small">{t.pieces} {t.pieces === 1 ? 'piece' : 'pieces'}{t.discount ? ` · ${disc} off` : ''}</Txt>
      </View>
      {order.note ? (
        <View style={styles.cardNote}>
          <Icon name="create-outline" size={14} color={colors.muted} />
          <Txt variant="small" numberOfLines={1} style={{ flex: 1 }}>{order.note}</Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 40, maxWidth: 1100, width: '100%', alignSelf: 'center' },
  head: { gap: 14, paddingBottom: 8 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 },
  date: { width: 180 },
  dateHalf: { flexGrow: 1, flexBasis: 140 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: touch, paddingLeft: 14, paddingRight: 4, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.pill },
  searchInput: { flex: 1, minWidth: 0, minHeight: touch - 2, fontFamily: fonts.regular, fontSize: 16, color: colors.ink, outlineStyle: 'none' } as never,
  clear: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  compact: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  small: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.white },
  smallOpen: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  smallHover: { backgroundColor: colors.surface },
  smallText: { fontSize: 14, flexShrink: 1 },
  iconButton: { width: 40, height: 40, marginLeft: 'auto', alignItems: 'center', justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: colors.accent },
  download: { marginLeft: 'auto' },
  tagButton: { marginLeft: 'auto' },
  tagButtonOn: { backgroundColor: colors.accent },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  headRow: { minHeight: 40, backgroundColor: colors.surface, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  hover: { backgroundColor: colors.surface },
  noCell: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cNo: { width: 96 },
  cBuyer: { width: 116 },
  cWhen: { width: 96 },
  cNote: { flex: 1, minWidth: 0 },
  payCell: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  cardPay: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  cardNote: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  payTotals: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  payTotal: { flexGrow: 1, flexBasis: 140, gap: 2, paddingVertical: 10, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1.5 },
  payTotalHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  payDot: { width: 8, height: 8, borderRadius: 4 },
  payAmount: { fontSize: 18, lineHeight: 24, fontVariant: ['tabular-nums'] },
  cArrow: { width: 18 },
  cItems: { width: 50, textAlign: 'right' },
  cPay: { width: 128 },
  cDisc: { width: 78, textAlign: 'right' },
  cTotal: { width: 100, textAlign: 'right', fontVariant: ['tabular-nums'] },
  buyerCell: { gap: 4, paddingVertical: 8, alignItems: 'flex-start' },
  whenCell: { gap: 2, paddingVertical: 8, alignItems: 'flex-start' },
  dueRow: { flexDirection: 'row' },
  duePill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.warnBg, color: colors.warnInk, fontSize: 12, lineHeight: 16, overflow: 'hidden' },
  latePill: { backgroundColor: colors.accentSoft, color: colors.accent },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.warnBg, color: colors.warnInk, fontSize: 11, lineHeight: 15, overflow: 'hidden' },
  card: { gap: 4, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardNo: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
});
