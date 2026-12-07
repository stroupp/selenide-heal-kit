import React, { useState } from 'react';
import { AcmeButton, AcmeInput, AcmeSelect } from 'acme-ui';
import { defineMicroApp } from '../mount.jsx';
import { ContactSection } from './ContactSection.jsx';
import { PhoneRow } from './PhoneRow.jsx';

export const tagName = 'mfe-profile';

const SEGMENTS = [
  { value: 'retail', text: 'Retail' },
  { value: 'business', text: 'Business' }
];

// A screen built from library components and sub components, without a single test id.
function ProfileApp() {
  const [name, setName] = useState('');
  const [segment, setSegment] = useState('retail');
  const [email, setEmail] = useState('');
  const [newsletter, setNewsletter] = useState(false);
  const [phones, setPhones] = useState([{ id: 'mobile', number: '' }, { id: 'home', number: '' }]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  function saveProfile() {
    if (!name.trim()) {
      setError('Enter a name.');
      setSaved('');
      return;
    }
    setError('');
    setSaved(`Profile of ${name} saved as ${segment}${newsletter ? ' with newsletter' : ''}.`);
  }

  function setPhone(id, number) {
    setPhones(phones.map(phone => (phone.id === id ? { ...phone, number } : phone)));
  }

  return (
    <main data-test-id="profile-page">
      <h1>Profile</h1>

      <AcmeInput data-test-id="profile-input-full-name" label="Full name" value={name} onChange={setName} required error={error} />
      <AcmeSelect data-test-id="profile-select-segment" label="Segment" options={SEGMENTS} value={segment} onChange={setSegment} />

      <ContactSection email={email} onEmailChange={setEmail} newsletter={newsletter} onNewsletterChange={setNewsletter} />

      {phones.map(phone => (
        <PhoneRow data-test-id={`profile-item-${phone.id}`} key={phone.id} label={phone.id} number={phone.number} onChange={number => setPhone(phone.id, number)} />
      ))}

      <AcmeButton data-test-id="profile-btn-save" variant="primary" onClick={saveProfile}>Save profile</AcmeButton>

      {saved && <p data-test-id="profile-alert-result" className="result-message" role="status">{saved}</p>}
    </main>
  );
}

defineMicroApp(tagName, ProfileApp);
