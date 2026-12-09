import { createElement, useId } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, fonts, radius, touch } from './theme';
import { Txt } from './Txt';

interface Props {
  label: string;
  /** "HH:MM", or '' for none. */
  value: string;
  onChange: (time: string) => void;
}

/** The browser's own time picker (<input type="time">); clearing it leaves the time empty. */
export function TimeField({ label, value, onChange }: Props) {
  const id = useId();
  return (
    <View style={styles.wrap}>
      <label htmlFor={id}>
        <Txt weight="semibold" style={styles.label}>{label}</Txt>
      </label>
      {createElement('input', {
        id,
        type: 'time',
        step: 300,
        value,
        onChange: (e: { target: { value: string } }) => onChange(e.target.value),
        style: inputStyle,
      })}
    </View>
  );
}

const inputStyle = {
  minHeight: touch + 2,
  boxSizing: 'border-box',
  padding: '0 12px',
  border: `1px solid ${colors.lineStrong}`,
  borderRadius: radius.md,
  background: colors.white,
  fontFamily: fonts.regular,
  fontSize: 16,
  color: colors.ink,
} as const;

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 14 },
});
