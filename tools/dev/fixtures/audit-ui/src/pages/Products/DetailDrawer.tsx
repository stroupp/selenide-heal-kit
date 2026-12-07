import React from 'react';
import { AcmeModal, AcmeInput, AcmeButton } from 'acme-ui';

export default function DetailDrawer({ open, onClose }) {
  return (
    <AcmeModal open={open} title="Detail">
      <AcmeInput name="note" />
      <AcmeButton onClick={onClose}>Close</AcmeButton>
    </AcmeModal>
  );
}
