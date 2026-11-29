import { StyleSheet, View } from 'react-native';

import type { PaymentMethod } from '@/domain/types';
import { paymentLabel } from '@/domain/types';

import { radius } from './theme';
import { Txt } from './Txt';

/**
 * One colour per payment method, so cash and QR code rows tell apart at a glance (client, round 8:
 * Cash green, GCash blue, QR code purple, BPI red). The label is always written too: the colour never carries the meaning alone.
 */
export const PAY_COLORS: Record<PaymentMethod, { bg: string; ink: string; dot: string }> = {
  cash: { bg: '#E3F3E8', ink: '#1E5E37', dot: '#2F8F55' },
  gcash: { bg: '#E3EDFB', ink: '#1B4C8C', dot: '#2F6FCC' },
  qr: { bg: '#EEE6F8', ink: '#55308F', dot: '#8456C9' },
  bpi: { bg: '#FCE5E2', ink: '#9A1F14', dot: '#D93A2B' },
};

export function PayChip({ method, text }: { method: PaymentMethod; text?: string }) {
  const c = PAY_COLORS[method];
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <View style={[styles.dot, { backgroundColor: c.dot }]} />
      <Txt weight="semibold" numberOfLines={1} style={styles.text} color={c.ink}>{text ?? paymentLabel(method)}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  text: { fontSize: 13, lineHeight: 18 },
});
