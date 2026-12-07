import React from 'react';

// Sub component that belongs to the profile page and is used there once.
export function ContactSection({ email, onEmailChange, newsletter, onNewsletterChange }) {
  return (
    <fieldset data-test-id="contact-section-fieldset">
      <legend>Contact</legend>
      <label>
        E-mail
        <input data-test-id="contact-section-input-e-mail" type="email" value={email} onChange={event => onEmailChange(event.target.value)} />
      </label>
      <label>
        <input data-test-id="contact-section-checkbox-newsletter" type="checkbox" checked={newsletter} onChange={event => onNewsletterChange(event.target.checked)} />
        Newsletter
      </label>
    </fieldset>
  );
}
