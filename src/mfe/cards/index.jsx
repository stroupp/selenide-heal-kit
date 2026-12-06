import React, { useState } from 'react';
import { defineMicroApp } from '../mount.jsx';
import { LimitField } from './LimitField.jsx';
import '../../ds/ds-button.js';

export const tagName = 'mfe-cards';

// A screen written without any test ids, as most existing screens are.
function CardsApp() {
  const [card, setCard] = useState('gold');
  const [limit, setLimit] = useState('');
  const [temporary, setTemporary] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  function saveLimit() {
    if (!limit || Number(limit) <= 0) {
      setError('Enter a valid limit.');
      setResult('');
      return;
    }
    setError('');
    setResult(`Limit of ${card} card set to ${limit} TRY${temporary ? ' (temporary)' : ''}.`);
  }

  return (
    <main data-test-id="cards-page">
      <h1>Card Limit</h1>

      <label>
        Card
        <select data-test-id="cards-card-select" value={card} onChange={event => setCard(event.target.value)}>
          <option value="gold">Gold card</option>
          <option value="platinum">Platinum card</option>
        </select>
      </label>

      <LimitField data-test-id="cards-new-limit-input" label="New limit" value={limit} onChange={setLimit} />

      <label>
        <input data-test-id="cards-temporary-limit-checkbox" type="checkbox" checked={temporary} onChange={event => setTemporary(event.target.checked)} />
        Temporary limit
      </label>

      <ds-button data-test-id="cards-save-limit-button" onClick={saveLimit}>Save limit</ds-button>

      {error && <p data-test-id="cards-error-message" className="error" role="alert">{error}</p>}

      {result && (
        <section data-test-id="cards-confirmation-panel" className="confirmation">
          <p data-test-id="cards-result-message" className="result-message">{result}</p>
        </section>
      )}
    </main>
  );
}

defineMicroApp(tagName, CardsApp);
