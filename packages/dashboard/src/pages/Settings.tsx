import { useEffect, useState } from 'react';
import { api, useApi } from '../api.ts';
import { Button, Card, ErrorBox, GATEWAY_NAMES } from '../components/ui.tsx';
import type { Faults, Odds, WebhookTarget } from '../types.ts';

interface Draft {
  url: string;
  secret: string;
  events: string[];
  enabled: boolean;
  gateway: string;
}

const SECRET_HELP: Record<string, string> = {
  razorpay: 'Secret (signs X-Razorpay-Signature)',
  phonepe: 'username:password (Authorization is SHA256 of it)',
  cashfree: 'Secret key (signs x-webhook-signature)',
  payu: 'Not used: PayU signs with the hash field and your salt',
  paytm: 'Not used: Paytm signs CHECKSUMHASH with your merchant key',
};

function TargetsEditor() {
  const { data, reload } = useApi<{ items: WebhookTarget[]; events: string[]; eventsByGateway?: Record<string, string[]> }>('/webhooks/targets');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (data) setDrafts(data.items.map((t) => ({ url: t.url, secret: t.secret, events: t.events ?? [], enabled: t.enabled !== false, gateway: t.gateway ?? 'razorpay' })));
  }, [data]);

  const update = (index: number, patch: Partial<Draft>) => setDrafts((all) => all.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  const save = () =>
    api('/webhooks/targets', { method: 'PUT', body: drafts.map((d) => ({ url: d.url, secret: d.secret, events: d.events.length ? d.events : null, enabled: d.enabled, gateway: d.gateway })) }).then(
      () => {
        setStatus({ ok: true, text: 'Saved.' });
        reload();
      },
      (e: unknown) => setStatus({ ok: false, text: e instanceof Error ? e.message : String(e) }),
    );

  return (
    <Card title="Webhook targets" actions={<Button onClick={() => setDrafts((d) => [...d, { url: 'http://127.0.0.1:3000/webhooks', secret: 'sandpay_webhook_secret', events: [], enabled: true, gateway: 'razorpay' }])}>Add target</Button>}>
      <div className="grid gap-4">
        {drafts.map((draft, index) => (
          <fieldset key={index} className="grid gap-2 rounded-md border border-sp-border p-3">
            <legend className="px-1 text-xs text-sp-muted">Target {index + 1}</legend>
            <label className="grid gap-1">
              <span className="text-xs text-sp-muted">URL</span>
              <input value={draft.url} onChange={(e) => update(index, { url: e.target.value })} className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5 font-mono" />
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-sp-muted">Gateway (which events, signed which way)</span>
              <select value={draft.gateway} onChange={(e) => update(index, { gateway: e.target.value, events: [] })} className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5">
                {Object.entries(GATEWAY_NAMES).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-sp-muted">{SECRET_HELP[draft.gateway] ?? 'Secret'}</span>
              <input value={draft.secret} onChange={(e) => update(index, { secret: e.target.value })} className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5 font-mono" />
            </label>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {(data?.eventsByGateway?.[draft.gateway] ?? data?.events ?? []).map((name) => (
                <label key={name} className="inline-flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.events.includes(name)}
                    onChange={(e) => update(index, { events: e.target.checked ? [...draft.events, name] : draft.events.filter((x) => x !== name) })}
                  />
                  <code className="font-mono text-xs">{name}</code>
                </label>
              ))}
            </div>
            <p className="text-xs text-sp-muted">No events ticked means all events.</p>
            <div className="flex gap-3">
              <label className="inline-flex items-center gap-1 text-sm">
                <input type="checkbox" checked={draft.enabled} onChange={(e) => update(index, { enabled: e.target.checked })} /> Enabled
              </label>
              <Button variant="danger" onClick={() => setDrafts((all) => all.filter((_, i) => i !== index))}>
                Remove
              </Button>
            </div>
          </fieldset>
        ))}
        <div>
          <Button variant="primary" onClick={() => void save()}>
            Save targets
          </Button>
        </div>
        {status && (status.ok ? <p role="status">{status.text}</p> : <ErrorBox message={status.text} />)}
      </div>
    </Card>
  );
}

const FAULT_FIELDS: { key: keyof Faults; label: string; help: string; max: number; step: number }[] = [
  { key: 'duplicateRate', label: 'Duplicate rate', help: 'Chance (0–1) a delivery is sent twice with the same event id.', max: 1, step: 0.05 },
  { key: 'outOfOrderRate', label: 'Out-of-order rate', help: 'Chance a delivery is held back 3 s so later events overtake it.', max: 1, step: 0.05 },
  { key: 'unsignedRate', label: 'Missing signature rate', help: 'Chance the X-Razorpay-Signature header is left out.', max: 1, step: 0.05 },
  { key: 'delayMs', label: 'Delay (ms)', help: 'Extra delay before every first attempt.', max: 600_000, step: 100 },
];

function FaultsEditor() {
  const { data, reload } = useApi<Faults>('/webhooks/faults');
  const [draft, setDraft] = useState<Faults | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(data), [data]);
  if (!draft) return null;
  const save = () => api('/webhooks/faults', { method: 'PUT', body: draft }).then(reload, (e: unknown) => setError(String(e)));
  return (
    <Card title="Webhook failure injection">
      <div className="grid gap-3 sm:grid-cols-2">
        {FAULT_FIELDS.map((f) => (
          <label key={f.key} className="grid gap-1">
            <span className="font-medium">{f.label}</span>
            <input
              type="number"
              min={0}
              max={f.max}
              step={f.step}
              value={draft[f.key] ?? 0}
              onChange={(e) => setDraft({ ...draft, [f.key]: Number(e.target.value) })}
              className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5"
            />
            <span className="text-xs text-sp-muted">{f.help}</span>
          </label>
        ))}
      </div>
      <Button variant="primary" className="mt-3" onClick={() => void save()}>
        Save
      </Button>
      {error && <ErrorBox message={error} />}
    </Card>
  );
}

interface ApiFaults {
  rateLimitRate: number;
  serverErrorRate: number;
  resetRate: number;
  delayMs: number;
}

const API_FAULT_FIELDS: { key: keyof ApiFaults; label: string; help: string; max: number; step: number }[] = [
  { key: 'rateLimitRate', label: '429 rate', help: 'Chance (0–1) an API request gets 429 Too Many Requests.', max: 1, step: 0.05 },
  { key: 'serverErrorRate', label: '500 rate', help: 'Chance an API request gets 500 SERVER_ERROR.', max: 1, step: 0.05 },
  { key: 'resetRate', label: 'Connection resets', help: 'Chance the connection drops with no response (network failure).', max: 1, step: 0.05 },
  { key: 'delayMs', label: 'Latency (ms)', help: 'Extra delay on every API request.', max: 60_000, step: 50 },
];

function ApiFaultsEditor() {
  const { data, reload } = useApi<ApiFaults>('/api-faults');
  const [draft, setDraft] = useState<ApiFaults | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(data), [data]);
  if (!draft) return null;
  const save = () => api('/api-faults', { method: 'PUT', body: draft }).then(reload, (e: unknown) => setError(String(e)));
  return (
    <Card title="API failure injection">
      <p className="mb-3 text-sm text-sp-muted">Faulted requests are answered before anything changes, so your client can always retry them safely.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {API_FAULT_FIELDS.map((f) => (
          <label key={f.key} className="grid gap-1">
            <span className="font-medium">{f.label}</span>
            <input
              type="number"
              min={0}
              max={f.max}
              step={f.step}
              value={draft[f.key] ?? 0}
              onChange={(e) => setDraft({ ...draft, [f.key]: Number(e.target.value) })}
              className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5"
            />
            <span className="text-xs text-sp-muted">{f.help}</span>
          </label>
        ))}
      </div>
      <Button variant="primary" className="mt-3" onClick={() => void save()}>
        Save
      </Button>
      {error && <ErrorBox message={error} />}
    </Card>
  );
}

const ODDS_FIELDS: { key: keyof Odds; label: string }[] = [
  { key: 'success', label: 'Success' },
  { key: 'pending', label: 'Pending' },
  { key: 'failure', label: 'Failure' },
];

/** The payment simulator: odds for "Auto" on pay pages and server-to-server UPI. */
function SimulatorEditor() {
  const { data, reload } = useApi<{ odds: Odds | null }>('/simulator');
  const [draft, setDraft] = useState<Odds>({ success: 0.8, pending: 0.1, failure: 0.1 });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (data?.odds) setDraft(data.odds);
  }, [data]);
  const save = (odds: Odds | null) => {
    setError(null);
    api('/simulator', { method: 'PUT', body: { odds } }).then(reload, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  const total = draft.success + draft.pending + draft.failure;
  const pct = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : '—');
  return (
    <Card title="Payment simulator" actions={<span className="text-sm text-sp-muted">{data?.odds ? 'On' : 'Off: payments always succeed'}</span>}>
      <p className="mb-3 text-sm text-sp-muted">Relative weights for the outcome of "Auto" payments and UPI collect requests. Magic values still win.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {ODDS_FIELDS.map((f) => (
          <label key={f.key} className="grid gap-1">
            <span className="font-medium">
              {f.label} <span className="text-sp-muted">({pct(draft[f.key])})</span>
            </span>
            <input type="number" min={0} step={0.05} value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: Number(e.target.value) })} className="rounded-md border border-sp-border bg-sp-surface px-3 py-1.5" />
          </label>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="primary" onClick={() => save(draft)}>
          Turn on with these odds
        </Button>
        {data?.odds && <Button onClick={() => save(null)}>Turn off</Button>}
      </div>
      {error && <ErrorBox message={error} />}
    </Card>
  );
}

function ResetCard() {
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <Card title="Reset data">
      <p className="mb-3 text-sp-muted">Deletes every order, payment, refund, event and webhook delivery in this SandPay. Settings stay.</p>
      <p className="mb-3 text-sm">
        <a className="text-sp-primary underline" href="/_sandpay/api/events.jsonl" download>
          Download this session (JSONL)
        </a>{' '}
        <span className="text-sp-muted">to replay its webhooks later with sandpay replay.</span>
      </p>
      {confirming ? (
        <div className="flex gap-2">
          <Button
            variant="danger"
            onClick={() =>
              void api('/reset', { method: 'POST' }).then(() => {
                setDone(true);
                setConfirming(false);
              })
            }
          >
            Yes, delete everything
          </Button>
          <Button onClick={() => setConfirming(false)}>Cancel</Button>
        </div>
      ) : (
        <Button variant="danger" onClick={() => setConfirming(true)}>
          Reset data…
        </Button>
      )}
      {done && <p role="status">All data deleted.</p>}
    </Card>
  );
}

export function SettingsPage() {
  return (
    <div className="grid gap-4">
      <TargetsEditor />
      <FaultsEditor />
      <SimulatorEditor />
      <ApiFaultsEditor />
      <ResetCard />
    </div>
  );
}
