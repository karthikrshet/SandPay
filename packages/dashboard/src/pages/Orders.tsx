import { useState } from 'react';
import { api, useApi } from '../api.ts';
import { Badge, Button, Card, Empty, ErrorBox, formatMoney, formatTime, GATEWAY_NAMES, GatewayBadge, Id, JsonView, Table, Timeline } from '../components/ui.tsx';
import { Link } from '../router.tsx';
import type { ChaosPreset, SandPayEvent, WireOrder, WirePayment, WireRefund } from '../types.ts';

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={value}
        placeholder={label}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-sp-border bg-sp-surface px-3 py-1.5 sm:w-72"
      />
    </label>
  );
}

export function GatewayFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="sr-only">Gateway</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5">
        <option value="">All gateways</option>
        {Object.entries(GATEWAY_NAMES).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** ?gateway=… from the address bar, so the Gateways page can link to a filtered list. */
export const initialGateway = (): string => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('gateway') ?? '';

export function OrdersPage() {
  const [query, setQuery] = useState('');
  const [gateway, setGateway] = useState(initialGateway);
  const { data, error } = useApi<{ items: WireOrder[] }>(`/orders?q=${encodeURIComponent(query)}&gateway=${encodeURIComponent(gateway)}`);
  return (
    <Card
      title="Orders"
      actions={
        <>
          <GatewayFilter value={gateway} onChange={setGateway} />
          <SearchBox value={query} onChange={setQuery} label="Search id, reference, notes" />
        </>
      }
    >
      {error && <ErrorBox message={error} />}
      {!data && !error && <Empty>Loading…</Empty>}
      {data && data.items.length === 0 && <Empty>No orders yet. Create one through any gateway's API; see Gateways for base URLs.</Empty>}
      {data && data.items.length > 0 && (
        <Table head={['Order', 'Gateway', 'Amount', 'Status', 'Attempts', 'Reference', 'Created']}>
          {data.items.map((o) => (
            <tr key={o.id} className="hover:bg-sp-canvas">
              <td className="px-3 py-2">
                <Link to={`/orders/${o.id}`} className="font-mono text-sp-primary underline-offset-2 hover:underline">
                  {o.id}
                </Link>
              </td>
              <td className="px-3 py-2">
                <GatewayBadge gateway={o.gateway} />
              </td>
              <td className="whitespace-nowrap px-3 py-2">{formatMoney(o.amount, o.currency)}</td>
              <td className="px-3 py-2">
                <Badge status={o.status} />
                {o.chaos && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-800">chaos: {o.chaos}</span>}
              </td>
              <td className="px-3 py-2">{o.attempts}</td>
              <td className="px-3 py-2">{o.receipt ?? '—'}</td>
              <td className="whitespace-nowrap px-3 py-2 text-sp-muted">{formatTime(o.created_at)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

export function PaymentRow({ payment, onChange }: { payment: WirePayment; onChange: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const capture = () => api(`/payments/${payment.id}/capture`, { method: 'POST' }).then(onChange, (e: unknown) => setError(String(e)));
  const resolve = (outcome: string) => api(`/payments/${payment.id}/resolve`, { method: 'POST', body: { outcome } }).then(onChange, (e: unknown) => setError(String(e)));
  return (
    <tr className="hover:bg-sp-canvas">
      <td className="px-3 py-2">
        <Link to={`/payments/${payment.id}`} className="font-mono text-sp-primary hover:underline">
          {payment.id}
        </Link>
      </td>
      <td className="px-3 py-2">
        {payment.method}
        {(payment.provider || payment.upi_flow || payment.emi_months) && <span className="ml-1 text-xs text-sp-muted">{[payment.upi_flow, payment.provider, payment.emi_months ? `${payment.emi_months} mo` : null].filter(Boolean).join(' · ')}</span>}
      </td>
      <td className="whitespace-nowrap px-3 py-2">{formatMoney(payment.amount, payment.currency)}</td>
      <td className="px-3 py-2">
        <Badge status={payment.status} />
        {payment.error_reason && <span className="ml-2 text-xs text-sp-muted">{payment.error_reason}</span>}
      </td>
      <td className="px-3 py-2">
        {payment.status === 'authorized' && (
          <Button variant="primary" onClick={() => void capture()}>
            Capture
          </Button>
        )}
        {payment.status === 'created' && (
          <span className="inline-flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void resolve('success')}>
              Bank says yes
            </Button>
            <Button variant="danger" onClick={() => void resolve('bank_down')}>
              Bank says no
            </Button>
          </span>
        )}
        {payment.status === 'failed' && (
          <Button onClick={() => void api(`/payments/${payment.id}/late-authorize`, { method: 'POST' }).then(onChange, (e: unknown) => setError(String(e)))}>
            Bank confirms late
          </Button>
        )}
        {error && <span className="text-xs text-red-700">{error}</span>}
      </td>
    </tr>
  );
}

export function RefundRow({ refund, onChange }: { refund: WireRefund; onChange: () => void }) {
  const act = (action: 'process' | 'fail') => void api(`/refunds/${refund.id}/${action}`, { method: 'POST' }).then(onChange, onChange);
  return (
    <tr>
      <td className="px-3 py-2 font-mono">{refund.id}</td>
      <td className="whitespace-nowrap px-3 py-2">{formatMoney(refund.amount, refund.currency)}</td>
      <td className="px-3 py-2">
        <Badge status={refund.status} />
      </td>
      <td className="px-3 py-2">{refund.speed_processed ?? refund.speed_requested}</td>
      <td className="space-x-2 px-3 py-2">
        {refund.status === 'pending' && (
          <>
            <Button onClick={() => act('process')}>Process now</Button>
            <Button variant="danger" onClick={() => act('fail')}>
              Fail refund
            </Button>
          </>
        )}
      </td>
    </tr>
  );
}

export function ChaosControl({ order, onChange }: { order: WireOrder; onChange: () => void }) {
  const { data } = useApi<{ items: ChaosPreset[] }>('/chaos/presets');
  const [error, setError] = useState<string | null>(null);
  const set = (preset: string) =>
    void api(`/orders/${order.id}/chaos`, { method: 'PUT', body: { preset: preset || null } }).then(onChange, (e: unknown) => setError(String(e)));
  const current = data?.items.find((p) => p.id === order.chaos);
  return (
    <Card title="Chaos">
      <label className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-sp-muted">Failure mode for this order</span>
        <select value={order.chaos ?? ''} onChange={(e) => set(e.target.value)} className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5">
          <option value="">None (behave normally)</option>
          {data?.items.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {current && <p className="mt-2 text-sm text-sp-muted">{current.effect}</p>}
      {error && <ErrorBox message={error} />}
    </Card>
  );
}

export function OrderDetail({ id }: { id: string }) {
  const { data, error, reload } = useApi<{ order: WireOrder; payments: WirePayment[]; refunds: WireRefund[]; events: SandPayEvent[] }>(`/orders/${encodeURIComponent(id)}`);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Empty>Loading…</Empty>;
  const { order, payments, refunds, events } = data;
  return (
    <div className="grid gap-4">
      <Card
        title={<Id value={order.id} />}
        actions={
          <>
            <GatewayBadge gateway={order.gateway} />
            <Badge status={order.status} />
          </>
        }
      >
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-sp-muted">Amount</dt>
            <dd className="text-lg font-semibold">{formatMoney(order.amount, order.currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-sp-muted">Paid</dt>
            <dd>{formatMoney(order.amount_paid, order.currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-sp-muted">Due</dt>
            <dd>{formatMoney(order.amount_due, order.currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-sp-muted">Attempts</dt>
            <dd>{order.attempts}</dd>
          </div>
          {order.reference && (
            <div className="col-span-2">
              <dt className="text-xs text-sp-muted">Merchant reference</dt>
              <dd className="font-mono">{order.reference}</dd>
            </div>
          )}
        </dl>
      </Card>
      <ChaosControl order={order} onChange={reload} />
      <Card title="Payments">
        {payments.length === 0 ? (
          <Empty>No payment attempts yet. Open checkout with this order_id.</Empty>
        ) : (
          <Table head={['Payment', 'Method', 'Amount', 'Status', '']}>
            {payments.map((p) => (
              <PaymentRow key={p.id} payment={p} onChange={reload} />
            ))}
          </Table>
        )}
      </Card>
      {refunds.length > 0 && (
        <Card title="Refunds">
          <Table head={['Refund', 'Amount', 'Status', 'Speed', '']}>
            {refunds.map((r) => (
              <RefundRow key={r.id} refund={r} onChange={reload} />
            ))}
          </Table>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Event timeline">
          <Timeline events={events} />
        </Card>
        <Card title="JSON">
          <JsonView value={order} />
        </Card>
      </div>
    </div>
  );
}
