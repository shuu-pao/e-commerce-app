import { useState } from 'react';

import { Field } from './Field';

interface Props {
  label: string;
  value: string;
  onChange: (time: string) => void;
}

const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** A time as HH:MM (24-hour), or empty. The web build uses the browser's time picker (TimeField.web.tsx). */
export function TimeField({ label, value, onChange }: Props) {
  const [text, setText] = useState(value);
  return (
    <Field
      label={label}
      value={text}
      placeholder="15:00"
      onChangeText={(t) => {
        setText(t);
        if (!t.trim()) onChange('');
        else if (isTime(t)) onChange(t);
      }}
      error={text && !isTime(text) ? 'Use HH:MM, like 15:00' : null}
    />
  );
}
