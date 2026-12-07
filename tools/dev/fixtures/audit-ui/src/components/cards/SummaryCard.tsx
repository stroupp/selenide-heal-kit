import React from 'react';
import { AcmeButton } from 'acme-ui';

export const SummaryCard = ({ card }) => {
  return (
    <div className="card">
      <span>{card.title}</span>
      <AcmeButton onClick={() => open(card)}>{t('card.detail')}</AcmeButton>
    </div>
  );
};
