import React from 'react';

// Reusable field. Extra props (data-test-id, aria-*, ...) are forwarded to the input.
export function LimitField({ label, value, onChange, ...inputProps }) {
  return (
    <label>
      {label}
      <input value={value} onChange={event => onChange(event.target.value)} placeholder="5000" {...inputProps} />
    </label>
  );
}
