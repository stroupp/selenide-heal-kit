import React from 'react';
import { createRoot } from 'react-dom/client';

const baseCss = `
  :host { display: block; max-width: 520px; background: #fff; border-radius: 10px; padding: 24px; box-shadow: 0 1px 4px rgba(0,0,0,.12); }
  label { display: block; margin-bottom: 14px; font-size: 14px; color: #333; }
  input, select { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 8px; font-size: 15px; }
  .error { color: #b3261e; }
  input[type=checkbox] { display: inline; width: auto; }
  .confirmation { margin-top: 20px; padding: 12px; background: #e7f6ec; border-radius: 6px; }
`;

// Registers a micro app as a custom element that renders React inside an open shadow root.
export function defineMicroApp(tagName, Component) {
  if (customElements.get(tagName)) {
    return;
  }

  customElements.define(tagName, class extends HTMLElement {
    connectedCallback() {
      const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = baseCss;
      const mount = document.createElement('div');
      shadow.replaceChildren(style, mount);
      this.reactRoot = createRoot(mount);
      this.reactRoot.render(<Component />);
    }

    disconnectedCallback() {
      this.reactRoot?.unmount();
    }
  });
}
