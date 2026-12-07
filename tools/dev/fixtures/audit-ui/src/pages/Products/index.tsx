import React, { lazy, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AcmeRow, AcmeTabs, AcmeAccordion, AcmeTable } from 'acme-ui';
import { FilterPanel, SummaryCard } from '@/components';
import ProductRow from 'components/ProductRow';
import { Toolbar } from './Toolbar';
import { Title, SaveButton } from './styles';

const DetailDrawer = lazy(() => import('./DetailDrawer'));

export default function ProductsPage({ funds, deposits, cards, rows }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState('funds');
  return (
    <AcmeRow>
      <Title>{t('products.title')}</Title>
      <Toolbar />
      <FilterPanel />
      <AcmeTabs activeKey={tab} onChange={setTab}>
        <AcmeAccordion title={t('products.accordion.funds')}>
          <AcmeTable dataSource={funds} columns={fundColumns} />
        </AcmeAccordion>
        <AcmeAccordion title={t('products.accordion.deposits')}>
          <AcmeTable dataSource={deposits} columns={depositColumns} />
        </AcmeAccordion>
      </AcmeTabs>
      {cards.map(card => <SummaryCard key={card.id} card={card} />)}
      <table>
        <tbody>{rows.map(row => <ProductRow key={row.id} row={row} />)}</tbody>
      </table>
      <SaveButton onClick={save}>{t('common.save')}</SaveButton>
      <DetailDrawer open={open} />
    </AcmeRow>
  );
}
