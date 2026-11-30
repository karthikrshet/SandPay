// One card per emulated gateway: where to point its SDK, the demo credentials, and how
// much traffic it has seen. Everything here is copyable.
import { useState } from 'react';
import { api, useApi } from '../api.ts';
import { Card, CopyButton, Empty, ErrorBox, GatewayBadge } from '../components/ui.tsx';
import { Link } from '../router.tsx';
import type { GatewayInfo } from '../types.ts';

/** Demo credentials shipped with SandPay. Public on purpose: they only work here. */
const DEMO: Record<string, [string, string][]> = {
  razorpay: [['key_id', 'rzp_test_SandPayDemo001'], ['key_secret', 'sandpay_demo_secret']],
  phonepe: [['client_id', 'SANDPAYTEST_CLIENT'], ['client_secret', 'sandpay_phonepe_secret'], ['client_version', '1']],
  cashfree: [['x-client-id', 'TEST_SANDPAY_APP_ID'], ['x-client-secret', 'cfsk_ma_test_sandpay_secret']],
  payu: [['key', 'sp_test_key'], ['salt', 'sp_test_salt']],
  paytm: [['MID', 'SANDPAYTEST0000001'], ['merchant key', 'SandPayPaytmKey1']],
  ccavenue: [['merchant_id', 'SANDPAYTEST1'], ['access_code', 'AVSP00SANDPAYTEST'], ['working key', 'SANDPAYCCAVENUEWORKINGKEY0000001']],
  easebuzz: [['key', 'SANDPAYTESTKEY'], ['salt', 'SANDPAYTESTSALT']],
  instamojo: [['client_id', 'test_sandpay_client'], ['client_secret', 'test_sandpay_secret'], ['private salt', 'sandpay_instamojo_salt']],
  juspay: [['API key', 'SANDPAYTESTAPIKEY'], ['merchant id', 'sandpay_test'], ['response key', 'sandpay_response_key']],
  pinelabs: [['client_id', 'sandpay-test-client'], ['client_secret', 'sandpay_plural_secret']],
  zaakpay: [['merchantIdentifier', 'sandpaytestmerchant0000000000001'], ['secret key', 'sandpay_zaakpay_secret_key']],
  billdesk: [['merchant id', 'SANDPAYUAT'], ['client id', 'sandpayuat'], ['secret', 'sandpay_billdesk_hmac_secret']],
  airpay: [['merchant id', 'SANDPAYTEST'], ['username', 'sandpayuser'], ['password', 'sandpaypass'], ['secret', 'sandpay_airpay_secret']],
  stripe: [['secret key', 'sk_test_sandpay_demo_key'], ['webhook secret', 'whsec_sandpay_demo']],
  paypal: [['client id', 'SandPaySandboxClientId'], ['secret', 'SandPaySandboxSecret']],
};

const HOW: Record<string, string> = {
  razorpay: 'Point the Razorpay SDK host at this server (see the Node shim).',
  phonepe: 'Use this as the PG v2 base URL instead of api-preprod.phonepe.com/apis/pg-sandbox.',
  cashfree: 'Use this instead of https://sandbox.cashfree.com/pg.',
  payu: 'Post your checkout form here instead of https://test.payu.in/_payment.',
  paytm: 'Use this host instead of securegw-stage.paytm.in.',
  ccavenue: 'Post encRequest here instead of test.ccavenue.com; the APIs answer at /apis/servlet/DoWebTrans.',
  easebuzz: 'Use this host instead of testpay.easebuzz.in (and testdashboard.easebuzz.in for APIs).',
  instamojo: 'Use this instead of https://test.instamojo.com.',
  juspay: 'Use this as the base URL instead of https://sandbox.juspay.in.',
  pinelabs: 'Use this instead of the Plural UAT host (pluraluat.v2.pinepg.in).',
  zaakpay: 'Use this instead of https://zaakstaging.zaakpay.com.',
  billdesk: 'Use this instead of https://uat1.billdesk.com/u2 (JOSE, HS256).',
  airpay: 'Post your checkout here instead of payments.airpay.co.in.',
  stripe: 'Point the Stripe SDK host here; send your sk_test_ key as usual.',
  paypal: 'Use this instead of https://api-m.sandbox.paypal.com.',
};

const MODES = [
  ['up', 'Up'],
  ['degraded', 'Degraded'],
  ['down', 'Down'],
] as const;

/** Outage switch: take this gateway down or degrade it to test failover. */
function OutageSwitch({ gateway, onChange }: { gateway: GatewayInfo; onChange: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const current = gateway.status ?? 'up';
  return (
    <fieldset className="mt-4 border-t border-sp-border pt-3">
      <legend className="sr-only">{`Outage mode for ${gateway.label}`}</legend>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-sp-muted">Status</span>
        {MODES.map(([mode, label]) => (
          <label key={mode} className={`cursor-pointer rounded-full border px-3 py-1 ${current === mode ? (mode === 'up' ? 'border-green-700 bg-green-50 text-green-800' : 'border-red-700 bg-red-50 text-red-800') : 'border-sp-border'}`}>
            <input
              type="radio"
              className="sr-only"
              name={`outage-${gateway.id}`}
              value={mode}
              checked={current === mode}
              onChange={() => void api(`/gateways/${gateway.id}/outage`, { method: 'PUT', body: { mode } }).then(onChange, (e: unknown) => setProblem(String(e)))}
            />
            {label}
          </label>
        ))}
      </div>
      {problem && <ErrorBox message={problem} />}
    </fieldset>
  );
}

export function GatewaysPage() {
  const { data, error, reload } = useApi<{ items: GatewayInfo[] }>('/gateways');
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Empty>Loading…</Empty>;
  const origin = window.location.origin;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {data.items.map((gateway) => {
        const base = gateway.id === 'payu' ? `${origin}/_payment` : `${origin}${gateway.basePath}`;
        return (
          <Card key={gateway.id} title={<GatewayBadge gateway={gateway.id} />} actions={<Link to={`/orders?gateway=${gateway.id}`} className="text-sm text-sp-primary hover:underline">{`${gateway.orders} orders · ${gateway.payments} payments`}</Link>}>
            <p className="text-sm text-sp-muted">{HOW[gateway.id]}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-sp-canvas px-2 py-1 font-mono text-sm">{base}</code>
              <CopyButton value={base} label="Copy URL" />
            </div>
            <dl className="mt-4 grid gap-2 text-sm">
              {(DEMO[gateway.id] ?? []).map(([name, value]) => (
                <div key={name} className="flex flex-wrap items-center justify-between gap-2 border-t border-sp-border pt-2">
                  <dt className="text-sp-muted">{name}</dt>
                  <dd className="flex items-center gap-2">
                    <code className="font-mono">{value}</code>
                    <CopyButton value={value} />
                  </dd>
                </div>
              ))}
            </dl>
            <OutageSwitch gateway={gateway} onChange={reload} />
          </Card>
        );
      })}
    </div>
  );
}
