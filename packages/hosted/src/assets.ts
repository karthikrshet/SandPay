// Same-origin scripts for the hosted page (the CSP forbids inline scripts).
export { AUTOPOST_SCRIPT } from '@sandpay/gateway-kit';
export { PAY_CSS } from './theme.ts';

/** Accessible tabs: click or arrow keys switch the method and the hidden "method" field. */
export const PAY_SCRIPT = `(() => {
  const tabs = [...document.querySelectorAll('.sp-tab')];
  const method = document.getElementById('sp-method');
  const select = (tab, focus) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    }
    if (method) method.value = tab.dataset.method || 'upi';
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, false));
    tab.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (step) { e.preventDefault(); select(tabs[(i + step + tabs.length) % tabs.length], true); }
    });
  });
  const form = document.getElementById('sp-form');
  form?.addEventListener('submit', () => {
    for (const b of form.querySelectorAll('button[type="submit"]')) b.setAttribute('aria-disabled', 'true');
  });
})();
`;
