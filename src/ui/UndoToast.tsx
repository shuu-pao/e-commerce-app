import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radius } from './theme';
import { Txt } from './Txt';

/**
 * A dark message at the bottom of the screen with Undo and OK: the automatic "Selling at" switch
 * (round 9) and the catalog button on the Products list (round 10). Its parent must fill the screen.
 */
export function UndoToast({ children, onUndo, onClose }: { children: ReactNode; onUndo: () => void; onClose: () => void }) {
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.toast} accessibilityRole="alert">
        {children}
        <Pressable accessibilityRole="button" onPress={onUndo} style={styles.button}>
          <Txt weight="bold" color="#F7C6D4">Undo</Txt>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.button}>
          <Txt weight="bold" color={colors.white}>OK</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 24, alignItems: 'center', paddingHorizontal: 16 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 560, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, borderRadius: radius.lg, backgroundColor: colors.ink, boxShadow: '0 10px 30px rgba(31, 26, 28, 0.3)' },
  button: { minHeight: 40, paddingHorizontal: 10, justifyContent: 'center' },
});
