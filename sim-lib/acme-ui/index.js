// Stand-in for a company component library. Three components that treat extra props in the three
// ways a real library does, so the flow can be tried against each:
//   AcmeButton  forwards extra props to the <button> itself       -> a test id lands on the element
//   AcmeInput   forwards extra props to a wrapper <div>           -> the id lands on the wrapper, the <input> is inside
//   AcmeSelect  ignores extra props                               -> the id never reaches the DOM
import React from 'react';

const h = React.createElement;

export function AcmeButton({ variant = 'primary', loading = false, children, ...rest }) {
  return h('button', { type: 'button', className: `acme-button acme-button--${variant}`, disabled: loading, ...rest }, children);
}

export function AcmeInput({ label, value, onChange, error, required = false, ...rest }) {
  return h('div', { className: 'acme-input', ...rest },
    h('label', null, label, required ? ' *' : '',
      h('input', { value, onChange: event => onChange(event.target.value) })),
    error ? h('span', { className: 'acme-input__error' }, error) : null);
}

export function AcmeSelect({ label, options, value, onChange }) {
  return h('div', { className: 'acme-select' },
    h('label', null, label,
      h('select', { value, onChange: event => onChange(event.target.value) },
        options.map(option => h('option', { key: option.value, value: option.value }, option.text)))));
}
