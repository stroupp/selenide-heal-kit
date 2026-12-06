import React, { useState } from 'react';
import { defineMicroApp } from '../mount.jsx';
import { tid } from '../../uiVersion.js';
import '../../ds/ds-button.js';

export const tagName = 'mfe-transfer';

function TransferApp() {
  const [sourceAccount, setSourceAccount] = useState('checking');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [confirmation, setConfirmation] = useState('');

  function submitTransfer() {
    setConfirmation(`Transfer of ${amount} TRY to ${recipient} was submitted from ${sourceAccount}.`);
  }

  return (
    <main data-test-id="transfer-page">
      <h1>Money Transfer</h1>

      <label>
        Source account
        <select
          data-test-id="transfer-source-account-select"
          value={sourceAccount}
          onChange={event => setSourceAccount(event.target.value)}
        >
          <option value="checking">Checking account</option>
          <option value="savings">Savings account</option>
        </select>
      </label>

      <label>
        Recipient
        <input
          data-test-id={tid('recipient-name-input', 'transfer-recipient-input')}
          value={recipient}
          onChange={event => setRecipient(event.target.value)}
          placeholder="Recipient name"
        />
      </label>

      <label>
        Amount
        <input
          data-test-id="transfer-amount-input"
          value={amount}
          onChange={event => setAmount(event.target.value)}
          placeholder="100"
        />
      </label>

      <ds-button data-test-id={tid('transfer-submit-button', 'transfer-confirm-button')} onClick={submitTransfer}>
        Submit transfer
      </ds-button>

      {confirmation && (
        <section className="confirmation" data-test-id="transfer-confirmation-panel">
          <h2>Transfer submitted</h2>
          <p data-test-id="transfer-confirmation-message">{confirmation}</p>
        </section>
      )}
    </main>
  );
}

defineMicroApp(tagName, TransferApp);
