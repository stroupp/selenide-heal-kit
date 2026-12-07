import React from 'react';

// Sub component rendered once per phone: a fixed test id inside it would repeat.
export function PhoneRow({ label, number, onChange }) {
  return (
    <label>
      Phone ({label})
      <input type="tel" value={number} onChange={event => onChange(event.target.value)} />
    </label>
  );
}
