import React from 'react';
import { defineMicroApp } from '../mount.jsx';

export const tagName = 'mfe-accounts';

const accounts = [
  { id: 'checking', name: 'Checking account', balance: '12.500,00 TRY' },
  { id: 'savings', name: 'Savings account', balance: '48.000,00 TRY' }
];

function AccountsApp() {
  return (
    <main data-test-id="accounts-page">
      <h1>Accounts</h1>
      <ul data-test-id="accounts-list">
        {accounts.map(account => (
          <li key={account.id} data-test-id={`accounts-item-${account.id}`}>
            {account.name}: {account.balance}
          </li>
        ))}
      </ul>
    </main>
  );
}

defineMicroApp(tagName, AccountsApp);
