// Thin adapters: each creates a checkout for (reference, amount in paise) on one gateway and
// returns where to send the customer. They throw GatewayError with `retryable` set for
// network errors, timeouts, 429 and 5xx — the failures a router should route around.
export class GatewayError extends Error {
  constructor(gateway, message, { retryable, status } = {}) {
    super(`${gateway}: ${message}`);
    this.gateway = gateway;
    this.retryable = Boolean(retryable);
    this.status = status ?? null;
  }
}

/** fetch with a timeout; network errors and timeouts become retryable GatewayErrors. */
export async function call(gateway, url, init, timeoutMs) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new GatewayError(gateway, error.name === 'TimeoutError' ? `timed out after ${timeoutMs} ms` : `network error (${error.message})`, { retryable: true });
  }
  const text = await response.text();
  const parse = () => {
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      return text;
    }
  };
  return { status: response.status, body: parse() };
}

const fail = (gateway, { status, body }) => {
  const message = body?.message ?? body?.error?.description ?? body?.error?.message ?? `HTTP ${status}`;
  throw new GatewayError(gateway, message, { status, retryable: status === 429 || status >= 500 });
};

export function cashfree({ baseUrl, appId = 'TEST_SANDPAY_APP_ID', secret = 'cfsk_ma_test_sandpay_secret' }) {
  const headers = { 'content-type': 'application/json', 'x-client-id': appId, 'x-client-secret': secret, 'x-api-version': '2023-08-01' };
  return {
    name: 'cashfree',
    async createCheckout({ reference, amount, phone }, timeoutMs) {
      const body = JSON.stringify({ order_id: reference, order_amount: amount / 100, order_currency: 'INR', customer_details: { customer_id: 'router', customer_phone: phone } });
      let res = await call('cashfree', `${baseUrl}/pg/orders`, { method: 'POST', headers, body }, timeoutMs);
      // A retry after a timeout can find the order already created: fetch it instead.
      if (res.status === 409) res = await call('cashfree', `${baseUrl}/pg/orders/${encodeURIComponent(reference)}`, { headers }, timeoutMs);
      if (res.status !== 200) fail('cashfree', res);
      return { gateway: 'cashfree', id: res.body.order_id, url: `${baseUrl}/_sandpay/pay/cashfree/${res.body.payment_session_id}` };
    },
  };
}

export function phonepe({ baseUrl, clientId = 'SANDPAYTEST_CLIENT', secret = 'sandpay_phonepe_secret' }) {
  let token = null;
  const getToken = async (timeoutMs) => {
    if (token && token.expiresAt * 1000 > Date.now() + 60_000) return token.value;
    const res = await call('phonepe', `${baseUrl}/apis/pg-sandbox/v1/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: secret, client_version: '1', grant_type: 'client_credentials' }) }, timeoutMs);
    if (res.status !== 200) fail('phonepe', res);
    token = { value: res.body.access_token, expiresAt: res.body.expires_at };
    return token.value;
  };
  return {
    name: 'phonepe',
    async createCheckout({ reference, amount }, timeoutMs) {
      const authorization = `O-Bearer ${await getToken(timeoutMs)}`;
      const res = await call('phonepe', `${baseUrl}/apis/pg-sandbox/checkout/v2/pay`, { method: 'POST', headers: { 'content-type': 'application/json', authorization }, body: JSON.stringify({ merchantOrderId: reference, amount, paymentFlow: { type: 'PG_CHECKOUT' } }) }, timeoutMs);
      if (res.status !== 200) fail('phonepe', res);
      return { gateway: 'phonepe', id: res.body.orderId, url: res.body.redirectUrl };
    },
  };
}

export function razorpay({ baseUrl, keyId = 'rzp_test_SandPayDemo001', keySecret = 'sandpay_demo_secret' }) {
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  return {
    name: 'razorpay',
    async createCheckout({ reference, amount }, timeoutMs) {
      const res = await call('razorpay', `${baseUrl}/v1/orders`, { method: 'POST', headers: { 'content-type': 'application/json', authorization }, body: JSON.stringify({ amount, currency: 'INR', receipt: reference }) }, timeoutMs);
      if (res.status !== 200) fail('razorpay', res);
      return { gateway: 'razorpay', id: res.body.id, url: null, checkout: { key: keyId, order_id: res.body.id } };
    },
  };
}
