// SandPay's own palette (docs/PLAN.md "Design system"), scoped inside a shadow root
// so nothing leaks into or out of the merchant page. No web fonts: works offline.
export const STYLES = `
:host { all: initial; }
.sp-overlay {
  --sp-primary: #2563EB; --sp-primary-hover: #1D4ED8; --sp-accent: #F59E0B;
  --sp-ink: #0F172A; --sp-muted: #475569; --sp-surface: #FFFFFF; --sp-canvas: #F6F8FA;
  --sp-border: #E2E8F0; --sp-success: #15803D; --sp-danger: #B91C1C;
  --sp-banner-bg: #FEF3C7; --sp-banner-ink: #78350F;
  position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: center; justify-content: center;
  background: rgba(15, 23, 42, 0.55); padding: 16px; box-sizing: border-box;
  font: 14px/1.45 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--sp-ink);
}
.sp-sheet {
  width: 100%; max-width: 420px; max-height: calc(100vh - 32px); overflow: auto; background: var(--sp-surface);
  border-radius: 12px; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.35); box-sizing: border-box;
}
.sp-banner {
  background: var(--sp-banner-bg); color: var(--sp-banner-ink); font-weight: 600; font-size: 12px;
  letter-spacing: 0.02em; text-align: center; padding: 8px 12px; border-radius: 12px 12px 0 0;
}
.sp-header { display: flex; justify-content: space-between; gap: 12px; padding: 16px 20px 8px; }
.sp-title { margin: 0; font-size: 16px; font-weight: 600; }
.sp-desc { margin: 2px 0 0; color: var(--sp-muted); }
.sp-close {
  border: 0; background: transparent; color: var(--sp-muted); font-size: 22px; line-height: 1; cursor: pointer;
  width: 32px; height: 32px; border-radius: 6px; flex: none;
}
.sp-close:hover, .sp-close:focus-visible { background: var(--sp-canvas); color: var(--sp-ink); }
.sp-amount { padding: 0 20px; font-size: 26px; font-weight: 700; }
.sp-id { padding: 2px 20px 12px; color: var(--sp-muted); font-size: 12px; display: flex; align-items: center; gap: 6px; }
.sp-mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.sp-copy { border: 1px solid var(--sp-border); background: var(--sp-surface); border-radius: 4px; font-size: 11px; padding: 1px 6px; cursor: pointer; color: var(--sp-ink); }
.sp-tabs { display: flex; gap: 4px; padding: 0 20px; border-bottom: 1px solid var(--sp-border); overflow-x: auto; }
.sp-tab {
  border: 0; background: transparent; padding: 10px 10px; cursor: pointer; color: var(--sp-muted); font: inherit;
  border-bottom: 2px solid transparent; white-space: nowrap;
}
.sp-tab[aria-selected="true"] { color: var(--sp-primary); border-bottom-color: var(--sp-primary); font-weight: 600; }
.sp-body { padding: 14px 20px 18px; display: grid; gap: 8px; }
.sp-scenario {
  text-align: left; border: 1px solid var(--sp-border); background: var(--sp-surface); border-radius: 8px;
  padding: 10px 12px; cursor: pointer; font: inherit; color: var(--sp-ink); display: grid; gap: 2px;
}
.sp-scenario:hover, .sp-scenario:focus-visible { border-color: var(--sp-primary); }
.sp-scenario.sp-primary { background: var(--sp-primary); border-color: var(--sp-primary); color: #FFFFFF; }
.sp-scenario.sp-primary:hover, .sp-scenario.sp-primary:focus-visible { background: var(--sp-primary-hover); }
.sp-scenario[disabled] { opacity: 0.6; cursor: progress; }
.sp-label { font-weight: 600; }
.sp-effect { font-size: 12px; color: var(--sp-muted); }
.sp-primary .sp-effect { color: #FFFFFF; }
.sp-alert { border-radius: 8px; padding: 10px 12px; background: #FEF2F2; color: var(--sp-danger); border: 1px solid #FECACA; }
.sp-dismiss { justify-self: center; border: 0; background: transparent; color: var(--sp-muted); text-decoration: underline; cursor: pointer; font: inherit; padding: 6px; }
.sp-footer { padding: 10px 20px 14px; border-top: 1px solid var(--sp-border); color: var(--sp-muted); font-size: 11px; text-align: center; }
:focus-visible { outline: 2px solid var(--sp-accent); outline-offset: 2px; }
@media (max-width: 400px) { .sp-overlay { padding: 8px; } .sp-header, .sp-amount, .sp-id, .sp-body { padding-left: 14px; padding-right: 14px; } .sp-tabs { padding: 0 10px; } }
`;
