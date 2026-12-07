import React, { useEffect, useState } from 'react';
import { defineMicroApp } from '../mount.jsx';

export const tagName = 'mfe-accounts';

const money = (amount, currency) => `${amount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ${currency}`;

function AccountsApp() {
  const [accounts, setAccounts] = useState(null);

  useEffect(() => {
    fetch('/api/accounts.json').then(response => response.json()).then(data => setAccounts(data.accounts));
  }, []);

  return (
    <main data-test-id="accounts-page">
      <h1>Accounts</h1>
      <ul data-test-id="accounts-list">
        {(accounts ?? []).map(account => (
          <li key={account.id} data-test-id={`accounts-item-${account.id}`}>
            {account.name}: {money(account.balance, account.currency)}
            {account.blocked && <span data-test-id={`accounts-text-blocked-${account.id}`}> (blocked)</span>}
          </li>
        ))}
      </ul>
    </main>
  );
}

defineMicroApp(tagName, AccountsApp);
