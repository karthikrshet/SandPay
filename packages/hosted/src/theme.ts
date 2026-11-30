// Design tokens for every SandPay hosted page, dashboard and checkout. A Razorpay-style
// palette (deep navy panel, bright blue actions) so the flow feels like the real thing —
// but always SandPay's own wordmark and a TEST MODE banner, never a gateway's logo.

export const TOKENS = {
  navy: '#0C2651',
  navyLight: '#163A78',
  // Razorpay's current brand blue: white text on it passes WCAG AA (5:1), unlike #3395FF.
  blue: '#305EFF',
  blueHover: '#2448D6',
  blueSoft: '#E8EEFF',
  ink: '#0C2651',
  muted: '#51627E',
  line: '#E1E7F1',
  surface: '#FFFFFF',
  canvas: '#F3F6FB',
  success: '#17A34A',
  warning: '#B45309',
  danger: '#D92D20',
  testBanner: '#FFF4D6',
  testInk: '#7A4B00',
  radius: '10px',
  font: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
} as const;

/** Gateway accent shown as a small chip so testers know which emulator they are on. */
export const GATEWAY_ACCENTS: Readonly<Record<string, string>> = {
  razorpay: '#305EFF',
  phonepe: '#5F259F',
  cashfree: '#6933D3',
  payu: '#A6C307',
  paytm: '#00BAF2',
  ccavenue: '#C4122F',
  easebuzz: '#1E5EBB',
  instamojo: '#3B4BBB',
  juspay: '#0B57D0',
  pinelabs: '#006B5F',
  zaakpay: '#256B29',
  billdesk: '#8E1B1B',
  airpay: '#0F5E9C',
  stripe: '#5146D8',
  paypal: '#003087',
};

const t = TOKENS;

/** The hosted page stylesheet, served from /_sandpay/pay/assets/pay.css. */
export const PAY_CSS = `:root{--sp-navy:${t.navy};--sp-navy-2:${t.navyLight};--sp-blue:${t.blue};--sp-blue-hover:${t.blueHover};--sp-blue-soft:${t.blueSoft};--sp-ink:${t.ink};--sp-muted:${t.muted};--sp-line:${t.line};--sp-canvas:${t.canvas};--sp-success:${t.success};--sp-danger:${t.danger};--sp-radius:${t.radius}}
*{box-sizing:border-box}
html,body{margin:0}
body{font:15px/1.5 ${t.font};color:var(--sp-ink);background:var(--sp-canvas);-webkit-font-smoothing:antialiased}
.sp-test{background:${t.testBanner};color:${t.testInk};font-size:12px;font-weight:600;text-align:center;padding:7px 12px;letter-spacing:.02em}
.sp-shell{max-width:780px;margin:32px auto;display:grid;grid-template-columns:280px 1fr;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 18px 48px rgba(7,38,84,.16)}
.sp-side{background:linear-gradient(160deg,var(--sp-navy) 0%,var(--sp-navy-2) 100%);color:#fff;padding:28px 24px;display:flex;flex-direction:column;gap:18px}
.sp-brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:16px}
.sp-logo{width:34px;height:34px;border-radius:9px;background:var(--sp-blue);display:grid;place-items:center;font-weight:800;font-size:15px}
.sp-chip{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;background:rgba(255,255,255,.12);border-radius:999px;padding:4px 10px;width:max-content}
.sp-dot{width:8px;height:8px;border-radius:50%}
${Object.entries(GATEWAY_ACCENTS).map(([id, colour]) => `.sp-dot-${id}{background:${colour}}`).join('')}
.sp-label{font-size:12px;color:rgba(255,255,255,.7);margin:0}
.sp-amount{font-size:30px;font-weight:700;margin:2px 0 0;letter-spacing:-.01em}
.sp-ref{font-size:12px;color:rgba(255,255,255,.7);word-break:break-all;margin:0}
.sp-side-foot{margin-top:auto;font-size:11px;color:rgba(255,255,255,.6)}
.sp-main{padding:24px 26px;min-width:0}
.sp-main h1{font-size:17px;margin:0 0 4px}
.sp-muted{color:var(--sp-muted);font-size:13px;margin:0}
.sp-tabs{display:flex;gap:2px;margin:18px 0 14px;border-bottom:1px solid var(--sp-line);overflow-x:auto;scrollbar-width:thin}
.sp-tab{appearance:none;border:0;background:none;padding:10px 11px;white-space:nowrap;font:inherit;font-weight:600;color:var(--sp-muted);border-bottom:2px solid transparent;cursor:pointer}
.sp-tab[aria-selected="true"]{color:var(--sp-blue);border-bottom-color:var(--sp-blue)}
.sp-tab:focus-visible,.sp-pay:focus-visible,.sp-outcome input:focus-visible+span,.sp-field input:focus-visible,.sp-field select:focus-visible{outline:3px solid var(--sp-blue-soft);outline-offset:2px}
.sp-panel[hidden]{display:none}
.sp-field{display:grid;gap:6px;margin:0 0 12px}
.sp-field span{font-size:12px;font-weight:600;color:var(--sp-muted)}
.sp-field input,.sp-field select{font:inherit;padding:10px 12px;border:1px solid var(--sp-line);border-radius:8px;background:#fff;color:var(--sp-ink)}
.sp-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.sp-flows{border:0;padding:0;margin:0 0 10px;display:flex;flex-wrap:wrap;gap:12px;font-size:13px}.sp-flows legend{padding:0;margin-bottom:4px}.sp-flows input{accent-color:var(--sp-blue)}
.sp-upi{display:grid;grid-template-columns:150px 1fr;gap:16px;align-items:start}
.sp-qr{width:150px;height:150px;border:1px solid var(--sp-line);border-radius:8px}
.sp-apps{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.sp-app{font-size:12px;border:1px solid var(--sp-line);border-radius:999px;padding:4px 10px;color:var(--sp-ink);text-decoration:none}
.sp-outcomes{border:1px dashed #C9D6EA;border-radius:10px;padding:12px;margin:6px 0 16px;background:#FAFCFF}
.sp-outcomes legend{font-size:12px;font-weight:700;color:var(--sp-muted);padding:0 6px;text-transform:uppercase;letter-spacing:.06em}
.sp-outcome{display:flex;gap:10px;align-items:flex-start;padding:6px 4px;cursor:pointer}
.sp-outcome input{margin-top:4px;accent-color:var(--sp-blue)}
.sp-outcome strong{display:block;font-size:14px}
.sp-outcome small{color:var(--sp-muted);font-size:12px}
.sp-pay{width:100%;appearance:none;border:0;border-radius:8px;background:var(--sp-blue);color:#fff;font:inherit;font-weight:700;font-size:15px;padding:13px 16px;cursor:pointer;transition:background .15s}
.sp-pay:hover{background:var(--sp-blue-hover)}
.sp-cancel{display:block;text-align:center;margin-top:10px;color:var(--sp-muted);font-size:13px;background:none;border:0;font:inherit;cursor:pointer;width:100%}
.sp-note{margin-top:14px;font-size:11px;color:var(--sp-muted);text-align:center}
.sp-card{max-width:440px;margin:56px auto;background:#fff;border-radius:14px;padding:28px;box-shadow:0 18px 48px rgba(7,38,84,.12);text-align:center}
.sp-status{width:56px;height:56px;border-radius:50%;display:grid;place-items:center;margin:0 auto 12px;font-size:28px;color:#fff;background:var(--sp-blue)}
.sp-status-ok{background:var(--sp-success)}.sp-status-fail{background:var(--sp-danger)}.sp-status-pending{background:${t.warning}}
.sp-redirect .sp-card{margin-top:80px}
@media (max-width:720px){.sp-shell{grid-template-columns:1fr;margin:0;border-radius:0;box-shadow:none}.sp-side{padding:20px}.sp-amount{font-size:26px}.sp-main{padding:20px}.sp-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.sp-flows{border:0;padding:0;margin:0 0 10px;display:flex;flex-wrap:wrap;gap:12px;font-size:13px}.sp-flows legend{padding:0;margin-bottom:4px}.sp-flows input{accent-color:var(--sp-blue)}
.sp-upi{grid-template-columns:1fr}.sp-qr{margin:0 auto}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;
