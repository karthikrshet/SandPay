// Small shared pieces. All user data is rendered as text (React escapes it), never HTML.
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { SandPayEvent } from '../types.ts';

const TONES: Record<string, string> = {
  good: 'bg-green-100 text-green-800',
  warn: 'bg-amber-100 text-amber-900',
  bad: 'bg-red-100 text-red-800',
  info: 'bg-blue-100 text-blue-900',
  neutral: 'bg-slate-100 text-slate-700',
};

const STATUS_TONE: Record<string, keyof typeof TONES> = {
  paid: 'good', captured: 'good', processed: 'good', delivered: 'good', passed: 'good', won: 'good', active: 'good', completed: 'good',
  attempted: 'warn', authorized: 'warn', pending: 'warn', retrying: 'warn', partially_paid: 'warn', open: 'warn', under_review: 'warn', authenticated: 'warn',
  failed: 'bad', expired: 'bad', lost: 'bad', halted: 'bad', cancelled: 'neutral', refunded: 'info', created: 'neutral',
};

export function Badge({ status }: { status: string }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${TONES[STATUS_TONE[status] ?? 'neutral']}`}>{status}</span>;
}

const GATEWAY_STYLES: Record<string, string> = {
  razorpay: 'bg-gw-razorpay/10 text-gw-razorpay',
  phonepe: 'bg-gw-phonepe/10 text-gw-phonepe',
  cashfree: 'bg-gw-cashfree/10 text-gw-cashfree',
  payu: 'bg-gw-payu/10 text-gw-payu',
  paytm: 'bg-gw-paytm/10 text-gw-paytm',
  ccavenue: 'bg-gw-ccavenue/10 text-gw-ccavenue',
  easebuzz: 'bg-gw-easebuzz/10 text-gw-easebuzz',
  instamojo: 'bg-gw-instamojo/10 text-gw-instamojo',
  juspay: 'bg-gw-juspay/10 text-gw-juspay',
  pinelabs: 'bg-gw-pinelabs/10 text-gw-pinelabs',
  zaakpay: 'bg-gw-zaakpay/10 text-gw-zaakpay',
  billdesk: 'bg-gw-billdesk/10 text-gw-billdesk',
  airpay: 'bg-gw-airpay/10 text-gw-airpay',
  stripe: 'bg-gw-stripe/10 text-gw-stripe',
  paypal: 'bg-gw-paypal/10 text-gw-paypal',
};

export const GATEWAY_NAMES: Record<string, string> = {
  razorpay: 'Razorpay',
  phonepe: 'PhonePe',
  cashfree: 'Cashfree',
  payu: 'PayU',
  paytm: 'Paytm',
  ccavenue: 'CCAvenue',
  easebuzz: 'Easebuzz',
  instamojo: 'Instamojo',
  juspay: 'Juspay',
  pinelabs: 'Pine Labs Plural',
  zaakpay: 'Zaakpay',
  billdesk: 'BillDesk',
  airpay: 'Airpay',
  stripe: 'Stripe',
  paypal: 'PayPal',
};

/** A coloured chip naming the emulated gateway. */
export function GatewayBadge({ gateway }: { gateway: string | undefined }) {
  const id = gateway ?? 'razorpay';
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${GATEWAY_STYLES[id] ?? 'bg-slate-100 text-slate-700'}`}>{GATEWAY_NAMES[id] ?? id}</span>;
}

export function formatMoney(amount: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(amount / 100);
  } catch {
    return `${currency} ${(amount / 100).toFixed(2)}`;
  }
}

export const formatTime = (unixSeconds: number): string => new Date(unixSeconds * 1000).toLocaleString();
export const formatMs = (ms: number): string => new Date(ms).toLocaleString();

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="rounded border border-sp-border px-1.5 py-0.5 text-xs text-sp-muted hover:text-sp-ink"
      onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true))}
      aria-label={`${label}: ${value}`}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

export function Id({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <code className="font-mono text-[0.92em]">{value}</code>
      <CopyButton value={value} />
    </span>
  );
}

export function Button({ variant = 'secondary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }) {
  const styles = {
    primary: 'bg-sp-primary text-white hover:bg-sp-primary-hover border-transparent',
    secondary: 'bg-sp-surface text-sp-ink hover:border-sp-primary border-sp-border',
    danger: 'bg-sp-surface text-red-700 hover:border-red-500 border-sp-border',
  }[variant];
  return <button type="button" className={`rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${styles} ${className}`} {...props} />;
}

export function Card({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-sp-border bg-sp-surface">
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-sp-border px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function JsonView({ value }: { value: unknown }) {
  return <pre className="max-h-96 overflow-auto rounded-md bg-sp-canvas p-3 font-mono text-xs leading-relaxed">{JSON.stringify(value, null, 2)}</pre>;
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
      {message}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sp-muted">{children}</p>;
}

export function Timeline({ events }: { events: SandPayEvent[] }) {
  if (events.length === 0) return <Empty>No events yet.</Empty>;
  return (
    <ol className="space-y-2 border-l-2 border-sp-border pl-4">
      {events.map((event) => (
        <li key={event.id} className="relative">
          <span className="absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-sp-accent" aria-hidden="true" />
          <div className="flex flex-wrap items-baseline gap-x-3">
            <code className="font-mono text-sm font-semibold">{event.type}</code>
            <span className="text-xs text-sp-muted">{formatMs(event.at)}</span>
            <span className="font-mono text-xs text-sp-muted">#{event.seq}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-sp-muted">
          <tr>
            {head.map((h, index) => (
              <th key={h || `actions-${index}`} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                {h || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-sp-border">{children}</tbody>
      </table>
    </div>
  );
}
