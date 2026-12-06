// "Design system" button: a web component with its own shadow root.
// Inside a micro app this produces a nested shadow root (shell -> micro app -> ds-button).
// The test id lives on the host element (<ds-button data-test-id=...>), not on the inner <button>:
// ChromeDriver refuses to click an element two shadow levels deep ("click intercepted" by the host).
class DsButton extends HTMLElement {
  connectedCallback() {
    if (!this.shadowRoot) {
      const shadow = this.attachShadow({ mode: 'open' });
      shadow.innerHTML = `
        <style>
          button { background: #0b6bcb; color: #fff; border: 0; border-radius: 6px; padding: 10px 18px; font-size: 15px; cursor: pointer; }
        </style>
        <button type="button" data-test-id="ds-button-inner"><slot></slot></button>`;
    }
  }
}

if (!customElements.get('ds-button')) {
  customElements.define('ds-button', DsButton);
}
