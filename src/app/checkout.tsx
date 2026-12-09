import { router, useLocalSearchParams } from 'expo-router';
import { Drawer } from 'expo-router/drawer';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dateKey } from '@/domain/dates';
import { checkoutEvents, isOnDay } from '@/domain/events';
import { cashPortion, change, checkoutProblems, formatOrderNumber, quickCash, stillEditable, totals } from '@/domain/checkout';
import { centsToInput, formatPeso, parsePeso } from '@/domain/money';
import type { Discount, Id, Order, PaymentMethod } from '@/domain/types';
import { ONLINE_EVENT_ID, PAYMENT_METHODS } from '@/domain/types';
import { useAppState, useLive } from '@/data/hooks';
import { placeOrder } from '@/data/store';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { Choice } from '@/ui/Choice';
import { DeletedOrderNote } from '@/ui/DeletedOrderNote';
import { EventSelect } from '@/ui/EventMenu';
import { eventDates } from '@/ui/EventPicker';
import { Field } from '@/ui/Field';
import { OrderLines } from '@/ui/OrderLines';
import { SLIM_MENU_WIDTH } from '@/ui/Sidebar';
import { Empty, Row } from '@/ui/Screen';
import { colors, fonts, radius, touch, WIDE } from '@/ui/theme';
import { Txt } from '@/ui/Txt';
import { useFocusKey } from '@/ui/useFocusKey';

type DiscountChoice = 'none' | 'ten' | 'percent' | 'amount';
interface SplitRow {
  method: PaymentMethod;
  text: string;
}

const DISCOUNTS: { value: DiscountChoice; label: string }[] = [
  { value: 'none', label: 'No discount' },
  { value: 'ten', label: '10% off' },
  { value: 'percent', label: 'Percent off' },
  { value: 'amount', label: 'Peso amount off' },
];

function initialDiscount(order: Order | undefined): [DiscountChoice, string] {
  const d = order?.discount;
  if (!d || d.kind === 'none') return ['none', ''];
  if (d.kind === 'percent') return d.percent === 10 ? ['ten', ''] : ['percent', String(d.percent)];
  return ['amount', centsToInput(d.amount)];
}

export default function Checkout() {
  const focus = useFocusKey();
  const editingId = useAppState((s) => s.cart.editingOrderId);
  return <CheckoutForm key={`${editingId}-${focus}`} />;
}

function CheckoutForm() {
  // Mark as paid (Order summary) opens a not-paid order here with "Paid now" picked.
  const { pay } = useLocalSearchParams<{ pay?: string }>();
  const cart = useAppState((s) => s.cart);
  // The order the cart was opened from fills in the form; it is only saved over while it still exists.
  const opened = useAppState((s) => (s.cart.editingOrderId ? s.db.orders[s.cart.editingOrderId] : undefined));
  const editing = stillEditable(opened);
  const deletedMeanwhile = !!opened && !editing;
  const currentEventId = useAppState((s) => s.settings.currentEventId);
  const events = useLive('events');
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const twoColumns = (width >= WIDE ? width - SLIM_MENU_WIDTH : width) >= 900;

  const [eventId, setEventId] = useState<Id | null>(opened ? opened.eventId : currentEventId);
  const [[discountKind, discountText], setDiscount] = useState(() => initialDiscount(opened));
  const [buyerName, setBuyerName] = useState(opened?.buyer?.name ?? '');
  const [phone, setPhone] = useState(opened?.buyer?.phone ?? '');
  const [address, setAddress] = useState(opened?.buyer?.address ?? '');
  const [feeText, setFeeText] = useState(opened?.deliveryFee ? centsToInput(opened.deliveryFee) : '');
  const [split, setSplit] = useState((opened?.payments.length ?? 0) > 1);
  const [method, setMethod] = useState<PaymentMethod>(opened?.payments[0]?.method ?? 'cash');
  const [rows, setRows] = useState<SplitRow[]>(() =>
    opened && opened.payments.length > 1
      ? opened.payments.map((p) => ({ method: p.method, text: centsToInput(p.amount) }))
      : [{ method: 'cash', text: '' }, { method: 'gcash', text: '' }],
  );
  const [cashText, setCashText] = useState(opened?.cashReceived ? centsToInput(opened.cashReceived) : '');
  // "Make an invoice for this buyer" (client, round 6): only for the buyers who ask for one.
  const [invoice, setInvoice] = useState(opened?.invoice ?? false);
  const [note, setNote] = useState(opened?.note ?? '');
  // "Show on invoice and receipt" (client, round 8): off unless she switches it on for this order.
  const [noteOnDocs, setNoteOnDocs] = useState(opened?.noteOnDocs ?? false);
  const [notPaidChoice, setNotPaid] = useState(pay ? false : opened ? !!opened.notPaid : true);
  const [tried, setTried] = useState(false);

  const online = eventId === ONLINE_EVENT_ID;
  const notPaid = invoice && notPaidChoice;
  const needsBuyer = online || invoice;

  // ---- Turn what was typed into an order --------------------------------------
  const percent = discountKind === 'percent' ? Number(discountText) : NaN;
  const percentError = discountKind === 'percent' && !(discountText !== '' && percent >= 0 && percent <= 100) ? 'Type a percent from 0 to 100.' : null;
  const amountOff = discountKind === 'amount' ? parsePeso(discountText) : null;
  const amountError = discountKind === 'amount' && amountOff === null ? 'Type an amount, like 50.' : null;
  const discount: Discount =
    discountKind === 'ten' ? { kind: 'percent', percent: 10 }
    : discountKind === 'percent' && !percentError ? { kind: 'percent', percent }
    : discountKind === 'amount' && amountOff !== null ? { kind: 'amount', amount: amountOff }
    : { kind: 'none' };

  const fee = online && feeText ? parsePeso(feeText) : 0;
  const feeError = fee === null ? 'Type an amount, like 80.' : null;
  const t = totals({ lines: cart.lines, discount, deliveryFee: fee ?? 0 });

  const rowAmounts = rows.map((r) => (r.text ? parsePeso(r.text) : 0));
  const payments = notPaid
    ? []
    : split
    ? rows.map((r, i) => ({ method: r.method, amount: rowAmounts[i] ?? 0 })).filter((p) => p.amount > 0)
    : [{ method, amount: t.total }];
  const left = t.total - payments.reduce((n, p) => n + p.amount, 0);
  const takesCash = !notPaid && payments.some((p) => p.method === 'cash');
  const cashReceived = takesCash && cashText ? parsePeso(cashText) : null;
  const cashError = takesCash && cashText && cashReceived === null ? 'Type an amount, like 1000.' : null;
  const changeDue = change(cashReceived, payments);

  const draft = {
    eventId,
    lines: cart.lines,
    discount,
    deliveryFee: fee ?? 0,
    payments,
    cashReceived: takesCash ? cashReceived : null,
    buyer: needsBuyer ? { name: buyerName.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}), address: address.trim() } : null,
    invoice,
    notPaid,
    note: note.trim() || undefined,
    noteOnDocs: invoice && note.trim() && noteOnDocs ? true : undefined,
  };
  const problems = [
    ...checkoutProblems(draft),
    ...[percentError, amountError, feeError, cashError].filter((e): e is string => !!e),
    ...(needsBuyer && !buyerName.trim() ? [invoice ? "Add the buyer's name for the invoice." : "Add the buyer's name for an online order."] : []),
    ...(!notPaid && split && rowAmounts.some((a) => a === null) ? ['One of the payment amounts isn’t a number.'] : []),
  ];

  const place = () => {
    setTried(true);
    if (problems.length) return;
    const order = placeOrder(draft);
    router.replace({ pathname: '/orders/[id]', params: editing ? { id: order.id } : { id: order.id, placed: '1' } });
  };

  // ---- Event options (round 9 question 1): Selling at, today's events, Online, No event ----
  const today = dateKey(new Date());
  const ownEventId = opened?.eventId ?? null;
  const eventSections = useMemo(() => {
    const items = checkoutEvents(events, today, currentEventId, ownEventId).map((e) => ({
      value: e.id,
      label: e.name,
      live: isOnDay(e, today),
      detail:
        [e.id === currentEventId ? 'Now selling' : e.id === ownEventId && !isOnDay(e, today) ? 'This order’s event' : '', eventDates(e)].filter(Boolean).join(' · '),
    }));
    return [{ items: [...items, { value: '', label: 'No event' }] }];
  }, [events, today, currentEventId, ownEventId]);

  if (cart.lines.length === 0) {
    return (
      <Empty title="Nothing to check out" message="Add products on the Sell screen first.">
        <Button label="Go to Sell" onPress={() => router.replace('/sell')} />
      </Empty>
    );
  }

  const summary = (
    <View style={styles.col}>
      <Button label="Back to the cart" variant="ghost" icon="chevron-back" onPress={() => router.navigate('/sell')} style={styles.backLink} />
      <OrderLines lines={cart.lines} />
      <Row label="Total order" value={`${t.pieces} ${t.pieces === 1 ? 'piece' : 'pieces'}`} />
      <Field label="Note" value={note} onChangeText={setNote} multiline placeholder="Like: GCash ref 4021, picks up Sunday" />
      {invoice && note.trim() ? <Checkbox label="Show on invoice and receipt" value={noteOnDocs} onChange={setNoteOnDocs} /> : null}
    </View>
  );

  const panel = (
    <View style={[styles.panel, twoColumns && styles.panelSide]}>
      <Section title="Event">
        <EventSelect label="Event" sections={eventSections} value={eventId ?? ''} onChange={(v) => setEventId(v || null)} />
        <Checkbox
          label="Make an invoice for this buyer"
          hint={invoice ? 'You get an Invoice and a Payment receipt to save as a picture or PDF.' : undefined}
          value={invoice}
          onChange={setInvoice}
        />
        {needsBuyer ? (
          <View style={styles.group}>
            <Field label="Buyer's name" value={buyerName} onChangeText={setBuyerName} autoCapitalize="words" error={tried && !buyerName.trim() ? (invoice ? 'Needed for the invoice.' : 'Needed for online orders.') : null} />
            <Field label="Contact number" optional value={phone} onChangeText={setPhone} keyboardType="phone-pad" inputMode="tel" autoComplete="tel" placeholder="0917 123 4567" />
            <Field label="Address" optional={!online} value={address} onChangeText={setAddress} multiline placeholder="Street, barangay, city" />
            {online ? <Field label="Delivery fee (₱)" numeric value={feeText} onChangeText={setFeeText} placeholder="0" error={feeError} /> : null}
          </View>
        ) : null}
        {invoice ? (
          <View style={styles.group}>
            <Choice
              label="Paid yet?"
              columns={2}
              options={[{ value: 'later', label: 'Not paid yet' }, { value: 'now', label: 'Paid now' }]}
              value={notPaidChoice ? 'later' : 'now'}
              onChange={(v) => setNotPaid(v === 'later')}
            />
            <Txt variant="small">
              {notPaidChoice
                ? 'The order is saved with its invoice and its pieces are held for the buyer. Tap Mark as paid on the order when they pay.'
                : 'Pick how they paid below. The receipt is ready right away.'}
            </Txt>
          </View>
        ) : null}
      </Section>

      <Section title="Discount">
        <Choice label="Discount" columns={2} options={DISCOUNTS} value={discountKind} onChange={(v) => setDiscount([v, ''])} />
        {discountKind === 'percent' ? (
          <Field label="Percent off (%)" numeric value={discountText} onChangeText={(v) => setDiscount(['percent', v])} placeholder="15" error={discountText || tried ? percentError : null} />
        ) : discountKind === 'amount' ? (
          <Field label="Amount off (₱)" numeric value={discountText} onChangeText={(v) => setDiscount(['amount', v])} placeholder="50" error={discountText || tried ? amountError : null} />
        ) : null}
      </Section>

      {notPaid ? null : <Section title="Paid by">
        {split ? (
          <View style={styles.group}>
            {rows.map((r, i) => (
              <View key={i} style={styles.splitRow}>
                <Choice
                  label={`Payment ${i + 1} method`}
                  options={PAYMENT_METHODS.map((m) => ({ value: m.id, label: m.label }))}
                  value={r.method}
                  onChange={(m) => setRows(rows.map((x, j) => (j === i ? { ...x, method: m } : x)))}
                  style={{ flex: 1 }}
                />
                <View style={styles.splitAmount}>
                  <Field
                    label={`Amount ${i + 1} (₱)`}
                    hideLabel
                    numeric
                    value={r.text}
                    placeholder="Type the amount"
                    onChangeText={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, text: v } : x)))}
                  />
                  {!r.text && left > 0 ? (
                    <Button label={`Rest: ${formatPeso(left)}`} variant="ghost" accessibilityLabel={`Put the remaining ${formatPeso(left)} here`} onPress={() => setRows(rows.map((x, j) => (j === i ? { ...x, text: centsToInput(left) } : x)))} />
                  ) : null}
                </View>
              </View>
            ))}
            <View style={styles.splitFoot}>
              {rows.length < 4 ? <Button label="Add a method" variant="ghost" icon="add" onPress={() => setRows([...rows, { method: 'gcash', text: '' }])} /> : <View />}
              <Txt weight="semibold" color={left === 0 ? colors.okInk : colors.accent}>
                {left > 0 ? `Still to pay ${formatPeso(left)}` : left < 0 ? `Over by ${formatPeso(-left)}` : 'Fully paid'}
              </Txt>
            </View>
          </View>
        ) : (
          <Choice label="Payment method" columns={2} options={PAYMENT_METHODS.map((m) => ({ value: m.id, label: m.label }))} value={method} onChange={setMethod} />
        )}
        <Button label={split ? 'Pay with one method' : 'Split payment'} variant="ghost" onPress={() => setSplit(!split)} style={styles.inlineButton} />
        {takesCash ? (
          <CashBox
            due={cashPortion(payments)}
            text={cashText}
            onChange={setCashText}
            received={cashReceived}
            changeDue={changeDue}
            error={cashError ?? (cashReceived !== null && changeDue === null ? 'Less than the cash amount.' : null)}
          />
        ) : null}
      </Section>}

      <View style={styles.totals}>
        <Row label="Subtotal" value={formatPeso(t.subtotal)} />
        {t.discount ? <Row label={discount.kind === 'percent' ? `Discount (${discount.percent}%)` : 'Discount'} value={formatPeso(-t.discount)} /> : null}
        {online ? <Row label="Delivery fee" value={formatPeso(t.deliveryFee)} /> : null}
      </View>
    </View>
  );

  // Pinned under the choices, so Place order never needs a scroll (design review 1, option B).
  const footer = (
    <View style={[styles.footer, { paddingBottom: 14 + (twoColumns ? 0 : insets.bottom) }]}>
      <View style={styles.footRow}>
        <Row label="Total" value={formatPeso(t.total)} strong />
        {/* The cash box can be scrolled out of view above, so the change shows here too. */}
        {takesCash && changeDue ? (
          <View style={styles.footChange} accessibilityLiveRegion="polite">
            <Txt weight="semibold" color={colors.okInk}>Change</Txt>
            <Txt weight="bold" color={colors.okInk} style={styles.footChangeAmount}>{formatPeso(changeDue)}</Txt>
          </View>
        ) : null}
      </View>
      {tried && problems.length ? (
        <View style={styles.problems} accessibilityLiveRegion="polite">
          {problems.map((p) => <Txt key={p} color={colors.accent} weight="semibold">{p}</Txt>)}
        </View>
      ) : null}
      {deletedMeanwhile && opened ? <DeletedOrderNote number={opened.number} /> : null}
      <Button
        label={
          editing && editing.notPaid && !notPaid ? `Mark ${formatOrderNumber(editing.number)} as paid`
          : editing ? `Save order ${formatOrderNumber(editing.number)}`
          : deletedMeanwhile ? 'Place as a new order'
          : notPaid ? 'Place order, not paid yet'
          : 'Place order'
        }
        size="lg"
        onPress={place}
      />
    </View>
  );

  return (
    <>
      <Drawer.Screen options={{ title: editing ? `Edit order ${formatOrderNumber(editing.number)}` : 'Checkout' }} />
      {twoColumns ? (
        <View style={styles.twoCol}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.pad}>{summary}</ScrollView>
          <View style={styles.side}>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">{panel}</ScrollView>
            {footer}
          </View>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.pad, styles.stack]} keyboardShouldPersistTaps="handled">
            {summary}
            {panel}
          </ScrollView>
          {footer}
        </View>
      )}
    </>
  );
}

/**
 * Cash received, with one-tap amounts and the change under it (design review 2): an empty box looks
 * empty, Exact and the next round bills fill it, and the change shows large and green once it's known.
 */
function CashBox({ due, text, onChange, received, changeDue, error }: {
  due: number;
  text: string;
  onChange: (text: string) => void;
  received: number | null;
  changeDue: number | null;
  error: string | null;
}) {
  const amounts = [{ label: 'Exact', cents: due }, ...quickCash(due).map((c) => ({ label: formatPeso(c), cents: c }))];
  return (
    <View style={styles.cashBox}>
      <Field label="Cash received (₱)" numeric value={text} onChangeText={onChange} placeholder="Type the amount" error={error} />
      <View style={styles.quickRow} accessibilityRole="radiogroup" accessibilityLabel="Quick cash amounts">
        {amounts.map((a) => {
          const on = received === a.cents;
          return (
            <Pressable
              key={a.label}
              accessibilityRole="radio"
              aria-checked={on}
              accessibilityLabel={a.label === 'Exact' ? 'Exact, ' + formatPeso(a.cents) : a.label}
              onPress={() => onChange(centsToInput(a.cents))}
              style={({ hovered }) => [styles.quick, on ? styles.quickOn : hovered && styles.quickHover]}
            >
              <Txt style={[styles.quickText, on && styles.quickTextOn]}>{a.label}</Txt>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.changeStrip, changeDue !== null && styles.changeStripOn]} accessibilityLiveRegion="polite">
        <Txt weight="semibold" color={changeDue !== null ? colors.okInk : colors.muted} style={styles.changeLabel}>Change</Txt>
        {changeDue === null ? (
          <Txt variant="small">Shows when you type</Txt>
        ) : changeDue === 0 ? (
          <Txt weight="bold" color={colors.okInk} style={styles.changeLabel}>No change</Txt>
        ) : (
          <Txt variant="big" color={colors.okInk} style={styles.changeBig}>{formatPeso(changeDue)}</Txt>
        )}
      </View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section} accessibilityRole="summary">
      <Txt variant="label">{title}</Txt>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  twoCol: { flex: 1, flexDirection: 'row', backgroundColor: colors.white },
  side: { width: 440, flexGrow: 0, borderLeftWidth: 1, borderLeftColor: colors.line, backgroundColor: colors.surface },
  footer: { gap: 10, paddingHorizontal: 20, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.surface, boxShadow: '0 -6px 18px rgba(31, 26, 28, 0.06)' },
  pad: { padding: 20, paddingBottom: 40 },
  stack: { gap: 24 },
  col: { gap: 12 },
  backLink: { alignSelf: 'flex-start', marginLeft: -8 },
  panel: { gap: 20 },
  panelSide: {},
  section: { gap: 10 },
  group: { gap: 12 },
  splitRow: { gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  splitAmount: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  splitFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  inlineButton: { alignSelf: 'flex-start', marginLeft: -8 },
  footRow: { gap: 6 },
  footChange: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, backgroundColor: colors.okBg },
  footChangeAmount: { fontSize: 22, lineHeight: 28, fontVariant: ['tabular-nums'] },
  cashBox: { gap: 10, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quick: { flexGrow: 1, flexBasis: 70, minHeight: touch, paddingHorizontal: 10, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.lineStrong, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  quickHover: { borderColor: colors.accent },
  quickOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  quickText: { fontFamily: fonts.semibold, fontSize: 15, fontVariant: ['tabular-nums'] },
  quickTextOn: { color: colors.white },
  changeStrip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.md, backgroundColor: colors.raised },
  changeStripOn: { backgroundColor: colors.okBg },
  changeLabel: { fontSize: 17 },
  changeBig: { fontSize: 30, lineHeight: 36 },
  totals: { gap: 8, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.line },
  problems: { gap: 4, padding: 12, borderRadius: radius.md, backgroundColor: colors.accentSoft },
});
