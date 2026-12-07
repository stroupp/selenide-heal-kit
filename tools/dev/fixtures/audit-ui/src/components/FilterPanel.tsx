import React from 'react';
import { AcmeSelect, AcmeDatePicker, AcmeCheckbox, AcmeButton, AcmeRow } from 'acme-ui';

export default function FilterPanel() {
  return (
    <AcmeRow>
      <AcmeSelect label={t('filter.segment')} options={segmentOptions} onChange={setSegment} />
      <AcmeDatePicker value={startDate} onChange={setStartDate} />
      <AcmeCheckbox checked={onlyActive} onChange={setOnlyActive} />
      <AcmeButton onClick={apply}>{t('filter.apply')}</AcmeButton>
    </AcmeRow>
  );
}
