// Minimal micro-frontend shell: hash router + lazy loading of micro apps.
// Each micro app registers a custom element that renders React inside an open shadow root.
const routes = {
  '/transfer': () => import('./mfe/transfer/index.jsx'),
  '/accounts': () => import('./mfe/accounts/index.jsx'),
  '/cards': () => import('./mfe/cards/index.jsx'),
  '/profile': () => import('./mfe/profile/index.jsx')
};

const outlet = document.getElementById('outlet');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function render() {
  const path = location.hash.slice(1);
  const load = routes[path];

  if (!load) {
    outlet.innerHTML = '<p data-test-id="shell-home">Select a page from the menu.</p>';
    return;
  }

  outlet.innerHTML = '<p data-test-id="shell-loading">Loading micro app...</p>';
  await delay(500); // simulated network latency of a remotely loaded micro app
  const mfe = await load();
  if (location.hash.slice(1) === path) {
    outlet.replaceChildren(document.createElement(mfe.tagName));
  }
}

window.addEventListener('hashchange', render);
render();
