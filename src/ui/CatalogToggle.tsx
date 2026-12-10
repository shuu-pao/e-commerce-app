import { Pressable, StyleSheet } from 'react-native';

import { pressedState } from './a11y';
import { Icon } from './Icon';
import { colors, radius } from './theme';
import { Txt } from './Txt';

/**
 * "In catalog" (green) or "Hidden" (grey): whether customers see a product or a colour, and the
 * button that switches it (round 10). `name` goes in the screen reader label.
 */
export function CatalogToggle({ shown, onPress, name, hiddenLabel = 'Hidden', compact, style }: {
  shown: boolean;
  onPress: () => void;
  name: string;
  hiddenLabel?: string;
  /** The eye alone, for a phone's narrow rows. */
  compact?: boolean;
  style?: object;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Show ${name} in catalog`}
      {...pressedState(shown)}
      onPress={onPress}
      style={({ hovered }) => [styles.pill, compact && styles.compact, shown ? styles.on : styles.off, hovered && (shown ? styles.onHover : styles.offHover), style]}
    >
      <Icon name={shown ? 'eye-outline' : 'eye-off-outline'} size={18} color={shown ? colors.okInk : colors.muted} />
      {compact ? null : (
        <Txt weight="semibold" color={shown ? colors.okInk : colors.muted} numberOfLines={1} style={styles.text}>
          {shown ? 'In catalog' : hiddenLabel}
        </Txt>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1 },
  compact: { width: 44, minHeight: 44, paddingHorizontal: 0 },
  on: { backgroundColor: colors.okBg, borderColor: '#9FCDB0' },
  off: { backgroundColor: colors.raised, borderColor: colors.lineStrong },
  onHover: { borderColor: colors.okInk },
  offHover: { borderColor: colors.muted },
  text: { fontSize: 14 },
});
