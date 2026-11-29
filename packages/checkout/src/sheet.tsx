// The checkout popup. Scenario buttons instead of a card form: no real card data
// can be typed into SandPay.
import { useEffect, useRef, useState } from 'preact/hooks';
import { isFailure, isPending, type CheckoutApi } from './api.ts';
import type { CheckoutError, CheckoutOptions, Method, OrderDetails, Scenario, SuccessResponse } from './types.ts';

const METHODS: { id: Method; label: string }[] = [
  { id: 'upi', label: 'UPI' },
  { id: 'card', label: 'Card' },
  { id: 'netbanking', label: 'Netbanking' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'emi', label: 'EMI' },
  { id: 'cardless_emi', label: 'Cardless EMI' },
  { id: 'paylater', label: 'Pay Later' },
  { id: 'bank_transfer', label: 'Bank transfer' },
  { id: 'app', label: 'Apps' },
];

/** What the fake customer "picks" for methods with a lender or app; shown under the tabs. */
export const METHOD_DEFAULTS: Partial<Record<Method, { provider?: string; emi_months?: number; note: string }>> = {
  emi: { emi_months: 6, note: 'Pays with a test credit card on a 6-month EMI.' },
  cardless_emi: { provider: 'zestmoney', emi_months: 3, note: 'Pays with ZestMoney cardless EMI, 3 months.' },
  paylater: { provider: 'lazypay', note: 'Pays later with LazyPay.' },
  bank_transfer: { note: 'Simulates an IMPS transfer to a virtual account.' },
  app: { provider: 'cred', note: 'Pays with CRED Pay.' },
};

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(amount / 100);
  } catch {
    return `${currency} ${(amount / 100).toFixed(2)}`;
  }
}

export interface SheetProps {
  options: CheckoutOptions;
  api: CheckoutApi;
  onSuccess: (response: SuccessResponse) => void;
  onFailure: (error: CheckoutError) => void;
  onDismiss: () => void;
}

export function Sheet({ options, api, onSuccess, onFailure, onDismiss }: SheetProps) {
  const [order, setOrder] = useState<OrderDetails | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [method, setMethod] = useState<Method>(options.prefill?.method ?? 'upi');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!options.order_id && !options.subscription_id) {
      setProblem('SandPay checkout needs an order_id (POST /v1/orders) or a subscription_id (POST /v1/subscriptions).');
      return;
    }
    const details = options.subscription_id ? api.subscription(options.subscription_id, options.key) : api.order(options.order_id ?? '', options.key);
    Promise.all([details, api.scenarios()])
      .then(([details, list]) => {
        setOrder(details);
        setScenarios(list);
      })
      .catch((error: unknown) => setProblem(error instanceof Error ? error.message : 'Could not reach SandPay.'));
  }, []);

  useEffect(() => {
    sheet.current?.querySelector<HTMLElement>('button')?.focus();
  }, [scenarios.length]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && options.modal?.escape !== false) {
      event.preventDefault();
      onDismiss();
      return;
    }
    if (event.key !== 'Tab' || !sheet.current) return;
    // Keep focus inside the dialog.
    const focusable = [...sheet.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
    const first = focusable[0];
    const last = focusable.at(-1);
    const active = (sheet.current.getRootNode() as ShadowRoot | Document).activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  const pay = async (scenario: Scenario) => {
    if ((!options.order_id && !options.subscription_id) || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const response = await api.pay({
        keyId: options.key,
        ...(options.subscription_id ? { subscriptionId: options.subscription_id } : { orderId: options.order_id ?? '' }),
        method,
        scenario: scenario.id,
        ...(options.prefill?.email && { email: options.prefill.email }),
        ...(options.prefill?.contact && { contact: options.prefill.contact }),
        ...(method === 'upi' && options.prefill?.vpa && { vpa: options.prefill.vpa }),
        ...(METHOD_DEFAULTS[method]?.provider && { provider: METHOD_DEFAULTS[method]?.provider }),
        ...(METHOD_DEFAULTS[method]?.emi_months && { emiMonths: METHOD_DEFAULTS[method]?.emi_months }),
      });
      if (isFailure(response)) {
        setProblem(`Payment failed: ${response.error.description}`);
        onFailure(response.error);
      } else if (isPending(response)) {
        // Like a UPI request waiting on the customer's phone: keep the sheet open, run no handler.
        setProblem(`Payment ${response.razorpay_payment_id} is pending with the bank. Resolve it from the SandPay dashboard.`);
      } else {
        onSuccess(response);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Payment request failed.');
    } finally {
      setBusy(false);
    }
  };

  const amount = order ? (options.amount !== undefined ? Number(options.amount) : order.amount_due) : null;
  const copyId = () => {
    const id = options.subscription_id ?? options.order_id;
    if (!id) return;
    void navigator.clipboard?.writeText(id).then(() => setCopied(true));
  };

  return (
    <div
      class="sp-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget && options.modal?.backdropclose) onDismiss();
      }}
    >
      <div class="sp-sheet" role="dialog" aria-modal="true" aria-labelledby="sp-title" ref={sheet} onKeyDown={onKeyDown}>
        <div class="sp-banner">TEST MODE · SandPay · no real money moves</div>
        <div class="sp-header">
          <div>
            <h2 class="sp-title" id="sp-title">{options.name ?? 'Test merchant'}</h2>
            {options.description && <p class="sp-desc">{options.description}</p>}
          </div>
          <button class="sp-close" type="button" aria-label="Close checkout" onClick={onDismiss}>
            ×
          </button>
        </div>
        {amount !== null && order && <div class="sp-amount">{formatMoney(amount, options.currency ?? order.currency)}</div>}
        {(options.subscription_id ?? options.order_id) && (
          <div class="sp-id">
            <span>{options.subscription_id ? 'Subscription' : 'Order'}</span>
            <span class="sp-mono">{options.subscription_id ?? options.order_id}</span>
            <button class="sp-copy" type="button" onClick={copyId} aria-label="Copy id">
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
        <div class="sp-tabs" role="tablist" aria-label="Payment method">
          {METHODS.map((m) => (
            <button key={m.id} class="sp-tab" type="button" role="tab" aria-selected={method === m.id} onClick={() => setMethod(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <div class="sp-body" role="tabpanel" aria-busy={busy}>
          {METHOD_DEFAULTS[method] && <p class="sp-desc">{METHOD_DEFAULTS[method]?.note}</p>}
          {problem && (
            <div class="sp-alert" role="alert">
              {problem}
            </div>
          )}
          {scenarios.map((scenario, index) => (
            <button key={scenario.id} type="button" class={`sp-scenario${index === 0 ? ' sp-primary' : ''}`} disabled={busy} onClick={() => void pay(scenario)}>
              <span class="sp-label">{scenario.label}</span>
              <span class="sp-effect">{scenario.effect}</span>
            </button>
          ))}
          <button type="button" class="sp-dismiss" onClick={onDismiss}>
            Close without paying
          </button>
        </div>
        <div class="sp-footer">SandPay is an independent test tool. It is not affiliated with Razorpay.</div>
      </div>
    </div>
  );
}
