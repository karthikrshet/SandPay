// One driver per gateway. Each behaves like a merchant integration: it creates orders,
// sends the customer through checkout, checks status and refunds through that gateway's
// own API and credentials, and reports results in the shared model (normalize.ts).
import type { GatewayId, Paise, PaymentMethod } from '@sandpay/core';
import { DEMO_CREDENTIALS, paiseToRupeeString } from '@sandpay/gateway-kit';
import { commandHash, requestHash } from '@sandpay/provider-payu';
import { generateSignature } from '@sandpay/provider-paytm';
import { apiHash as ezbApiHash, requestHash as ezbRequestHash } from '@sandpay/provider-easebuzz';
import { decrypt as ccDecrypt, encrypt as ccEncrypt, fromParams as ccFromParams, toParams as ccToParams } from '@sandpay/provider-ccavenue';
import { checksum as apChecksum, privateKey as apPrivateKey, toAirpay } from '@sandpay/provider-airpay';
import { decodeJws as bdDecode, signJws as bdSign } from '@sandpay/provider-billdesk';
import { dataChecksum as zpDataChecksum, fieldsChecksum as zpFieldsChecksum } from '@sandpay/provider-zaakpay';
import { expectOk, request } from './http.ts';
import { normalizeCashfree, normalizeCcavenue, normalizeJuspay, normalizeAirpay, normalizeBilldesk, normalizePaypal, normalizeStripe, normalizePinelabs, normalizeZaakpay, normalizePaytm, normalizePayu, normalizePhonePe, normalizeRazorpay, normalizeRefund, type NormalRefundState, type NormalState } from './normalize.ts';

export type CompatOutcome = 'success' | 'insufficient_funds' | 'pending';

export interface Driver {
  gateway: GatewayId;
  /** The gateway's own reference for an order when it is not the merchant's ref (Instamojo's request id). */
  reference?(ref: string): string;
  createOrder(ref: string, amount: Paise): Promise<void>;
  pay(ref: string, outcome: CompatOutcome, method: PaymentMethod): Promise<void>;
  status(ref: string): Promise<NormalState>;
  refund(ref: string, refundRef: string, amount: Paise): Promise<void>;
  refundStatus(ref: string, refundRef: string): Promise<NormalRefundState>;
}

const RAZORPAY_KEY = { id: 'rzp_test_SandPayDemo001', secret: 'sandpay_demo_secret' };

/** Fields the hosted pay page expects for each method. */
function payForm(outcome: CompatOutcome, method: PaymentMethod): Record<string, string> {
  return { method, outcome, ...(method === 'upi' && { vpa: 'compat@ybl', upi_flow: 'collect' }), ...(method === 'paylater' && { paylater_provider: 'lazypay' }), ...(method === 'netbanking' && { bank: 'HDFC' }) };
}

async function payHosted(base: string, path: string, outcome: CompatOutcome, method: PaymentMethod): Promise<void> {
  const response = await request(`${base}${path}`, { form: payForm(outcome, method) });
  if (response.status >= 400) throw new Error(`hosted payment failed with HTTP ${response.status}`);
}

export function razorpayDriver(base: string): Driver {
  const auth = { authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY.id}:${RAZORPAY_KEY.secret}`).toString('base64')}` };
  const orders = new Map<string, string>();
  const refunds = new Map<string, string>();
  const payments = async (orderId: string) => expectOk(await request(`${base}/v1/orders/${orderId}/payments`, { headers: auth }), 'list payments').json<{ items: { id: string; status: string }[] }>().items;
  return {
    gateway: 'razorpay',
    async createOrder(ref, amount) {
      const order = expectOk(await request(`${base}/v1/orders`, { headers: auth, json: { amount, currency: 'INR', receipt: ref } }), 'create order').json<{ id: string }>();
      orders.set(ref, order.id);
    },
    async pay(ref, outcome, method) {
      expectOk(await request(`${base}/_sandpay/checkout/pay`, { headers: { origin: 'http://localhost' }, json: { key_id: RAZORPAY_KEY.id, order_id: orders.get(ref), method, scenario: outcome } }), 'checkout pay');
    },
    async status(ref) {
      const orderId = orders.get(ref) ?? '';
      const order = expectOk(await request(`${base}/v1/orders/${orderId}`, { headers: auth }), 'fetch order').json<{ status: string }>();
      return normalizeRazorpay(order, (await payments(orderId))[0]);
    },
    async refund(ref, refundRef, amount) {
      const paid = (await payments(orders.get(ref) ?? '')).find((p) => p.status === 'captured');
      const refund = expectOk(await request(`${base}/v1/payments/${paid?.id ?? ''}/refund`, { headers: auth, json: { amount, receipt: refundRef } }), 'refund').json<{ id: string }>();
      refunds.set(refundRef, refund.id);
    },
    async refundStatus(_ref, refundRef) {
      return normalizeRefund(expectOk(await request(`${base}/v1/refunds/${refunds.get(refundRef) ?? ''}`, { headers: auth }), 'fetch refund').json<{ status: string }>().status);
    },
  };
}

export function phonepeDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.phonepe;
  const api = `${base}/apis/pg-sandbox`;
  const pages = new Map<string, string>();
  let token: string | null = null;
  const auth = async () => {
    token ??= expectOk(await request(`${api}/v1/oauth/token`, { form: { client_id: demo.id, client_secret: demo.secret, client_version: '1', grant_type: 'client_credentials' } }), 'token').json<{ access_token: string }>().access_token;
    return { authorization: `O-Bearer ${token}` };
  };
  return {
    gateway: 'phonepe',
    async createOrder(ref, amount) {
      const body = expectOk(await request(`${api}/checkout/v2/pay`, { headers: await auth(), json: { merchantOrderId: ref, amount, paymentFlow: { type: 'PG_CHECKOUT' } } }), 'pay').json<{ redirectUrl: string }>();
      pages.set(ref, new URL(body.redirectUrl).pathname);
    },
    pay: (ref, outcome, method) => payHosted(base, pages.get(ref) ?? '', outcome, method),
    async status(ref) {
      const body = expectOk(await request(`${api}/checkout/v2/order/${ref}/status?details=true`, { headers: await auth() }), 'status').json<{ state: string; paymentDetails: unknown[] }>();
      return normalizePhonePe(body.state, body.paymentDetails.length);
    },
    async refund(ref, refundRef, amount) {
      expectOk(await request(`${api}/payments/v2/refund`, { headers: await auth(), json: { merchantRefundId: refundRef, originalMerchantOrderId: ref, amount } }), 'refund');
    },
    async refundStatus(_ref, refundRef) {
      return normalizeRefund(expectOk(await request(`${api}/payments/v2/refund/${refundRef}/status`, { headers: await auth() }), 'refund status').json<{ state: string }>().state);
    },
  };
}

export function cashfreeDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.cashfree;
  const headers = { 'x-client-id': demo.id, 'x-client-secret': demo.secret, 'x-api-version': '2023-08-01' };
  const sessions = new Map<string, string>();
  return {
    gateway: 'cashfree',
    async createOrder(ref, amount) {
      const body = expectOk(await request(`${base}/pg/orders`, { headers, json: { order_id: ref, order_amount: Number(paiseToRupeeString(amount)), order_currency: 'INR', customer_details: { customer_id: 'compat_1', customer_phone: '9999999999' } } }), 'create order').json<{ payment_session_id: string }>();
      sessions.set(ref, body.payment_session_id);
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/cashfree/${sessions.get(ref) ?? ''}`, outcome, method),
    async status(ref) {
      const order = expectOk(await request(`${base}/pg/orders/${ref}`, { headers }), 'fetch order').json<{ order_status: string }>();
      const payments = expectOk(await request(`${base}/pg/orders/${ref}/payments`, { headers }), 'payments').json<{ payment_status: string }[]>();
      return normalizeCashfree(order.order_status, payments);
    },
    async refund(ref, refundRef, amount) {
      expectOk(await request(`${base}/pg/orders/${ref}/refunds`, { headers, json: { refund_id: refundRef, refund_amount: Number(paiseToRupeeString(amount)) } }), 'refund');
    },
    async refundStatus(ref, refundRef) {
      return normalizeRefund(expectOk(await request(`${base}/pg/orders/${ref}/refunds/${refundRef}`, { headers }), 'refund status').json<{ refund_status: string }>().refund_status);
    },
  };
}

export function payuDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.payu;
  const pages = new Map<string, string>();
  const requestIds = new Map<string, string>();
  const command = async <T>(name: string, var1: string, extra: Record<string, string> = {}) =>
    expectOk(await request(`${base}/merchant/postservice.php?form=2`, { form: { key: demo.id, command: name, var1, hash: commandHash(demo.id, name, var1, demo.secret), ...extra } }), name).json<T>();
  const verify = async (ref: string) => (await command<{ transaction_details: Record<string, { status: string; mihpayid: string }> }>('verify_payment', ref)).transaction_details[ref];
  return {
    gateway: 'payu',
    async createOrder(ref, amount) {
      const fields = { key: demo.id, txnid: ref, amount: paiseToRupeeString(amount), productinfo: 'compat', firstname: 'Compat', email: 'compat@example.com', phone: '9999999999', surl: 'http://localhost:3000/s', furl: 'http://localhost:3000/f' };
      const response = await request(`${base}/_payment`, { form: { ...fields, hash: requestHash(fields, demo.secret) } });
      if (response.status !== 303) throw new Error(`_payment failed with HTTP ${response.status}`);
      pages.set(ref, response.headers.get('location') ?? '');
    },
    pay: (ref, outcome, method) => payHosted(base, pages.get(ref) ?? '', outcome, method),
    async status(ref) {
      return normalizePayu((await verify(ref))?.status);
    },
    async refund(ref, refundRef, amount) {
      const mihpayid = (await verify(ref))?.mihpayid ?? '';
      const body = await command<{ status: number; request_id?: string; msg: string }>('cancel_refund_transaction', mihpayid, { var2: refundRef, var3: paiseToRupeeString(amount) });
      if (body.status !== 1 || !body.request_id) throw new Error(`refund failed: ${body.msg}`);
      requestIds.set(refundRef, body.request_id);
    },
    async refundStatus(_ref, refundRef) {
      const id = requestIds.get(refundRef) ?? '';
      const body = await command<{ transaction_details: Record<string, Record<string, { status: string }>> }>('check_action_status', id);
      return normalizeRefund(body.transaction_details[id]?.[id]?.status ?? 'pending');
    },
  };
}

export function paytmDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.paytm;
  const mid = demo.id;
  const tokens = new Map<string, string>();
  const signed = async <T>(path: string, body: object) => expectOk(await request(`${base}${path}`, { json: { body, head: { signature: generateSignature(JSON.stringify(body), demo.secret) } } }), path).json<{ body: T }>().body;
  const status = (ref: string) => signed<{ resultInfo: { resultStatus: string; resultCode: string }; txnId?: string }>('/v3/order/status', { mid, orderId: ref });
  return {
    gateway: 'paytm',
    async createOrder(ref, amount) {
      const body = { requestType: 'Payment', mid, websiteName: 'WEBSTAGING', orderId: ref, txnAmount: { value: paiseToRupeeString(amount), currency: 'INR' }, userInfo: { custId: 'compat_1' } };
      const result = await signed<{ txnToken?: string; resultInfo: { resultMsg: string } }>(`/theia/api/v1/initiateTransaction?mid=${mid}&orderId=${ref}`, body);
      if (!result.txnToken) throw new Error(`initiateTransaction failed: ${result.resultInfo.resultMsg}`);
      tokens.set(ref, result.txnToken);
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/paytm/${tokens.get(ref) ?? ''}`, outcome, method),
    async status(ref) {
      const { resultInfo } = await status(ref);
      return normalizePaytm(resultInfo.resultStatus, resultInfo.resultCode);
    },
    async refund(ref, refundRef, amount) {
      const { txnId } = await status(ref);
      const result = await signed<{ resultInfo: { resultStatus: string; resultMsg: string } }>('/refund/apply', { mid, txnType: 'REFUND', orderId: ref, txnId, refId: refundRef, refundAmount: paiseToRupeeString(amount) });
      if (result.resultInfo.resultStatus === 'TXN_FAILURE') throw new Error(`refund failed: ${result.resultInfo.resultMsg}`);
    },
    async refundStatus(ref, refundRef) {
      return normalizeRefund((await signed<{ resultInfo: { resultStatus: string } }>('/v2/refund/status', { mid, orderId: ref, refId: refundRef })).resultInfo.resultStatus);
    },
  };
}

export function ccavenueDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.ccavenue;
  const pages = new Map<string, string>();
  const api = async <T>(command: string, body: object) => {
    const response = expectOk(await request(`${base}/apis/servlet/DoWebTrans`, { form: { enc_request: ccEncrypt(JSON.stringify(body), demo.secret), access_code: demo.id, command, request_type: 'JSON', response_type: 'JSON', version: '1.2' } }), command);
    const params = ccFromParams(response.text);
    if (params.status !== '0') throw new Error(`${command} failed: ${params.enc_response ?? ''}`);
    return JSON.parse(ccDecrypt(params.enc_response ?? '', demo.secret)) as T;
  };
  const status = (ref: string) => api<{ order_status: string; reference_no: string }>('orderStatusTracker', { order_no: ref });
  return {
    gateway: 'ccavenue',
    async createOrder(ref, amount) {
      const data = { merchant_id: demo.extra.merchantId, order_id: ref, currency: 'INR', amount: paiseToRupeeString(amount), redirect_url: 'http://localhost:3000/cc', cancel_url: 'http://localhost:3000/cc-cancel' };
      const response = await request(`${base}/transaction/transaction.do?command=initiateTransaction`, { form: { encRequest: ccEncrypt(ccToParams(data), demo.secret), access_code: demo.id } });
      if (response.status !== 303) throw new Error(`initiateTransaction failed with HTTP ${response.status}`);
      pages.set(ref, response.headers.get('location') ?? '');
    },
    pay: (ref, outcome, method) => payHosted(base, pages.get(ref) ?? '', outcome, method),
    async status(ref) {
      return normalizeCcavenue((await status(ref)).order_status);
    },
    async refund(ref, refundRef, amount) {
      const { reference_no } = await status(ref);
      const body = await api<{ refund_status: number; reason: string }>('refundOrder', { reference_no, refund_amount: paiseToRupeeString(amount), refund_ref_no: refundRef });
      if (body.refund_status !== 0) throw new Error(`refund failed: ${body.reason}`);
    },
    async refundStatus(ref, refundRef) {
      const { reference_no } = await status(ref);
      const body = await api<{ refund_Details: { refund_ref_no: string; refund_status: string }[] }>('getRefundDetails', { reference_no });
      return normalizeRefund(body.refund_Details.find((r) => r.refund_ref_no === refundRef)?.refund_status ?? 'pending');
    },
  };
}

export function easebuzzDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.easebuzz;
  const keys = new Map<string, { access: string; amount: string }>();
  const contact = { email: 'compat@example.com', phone: '9999999999' };
  const retrieve = async (ref: string) => {
    const amount = keys.get(ref)?.amount ?? '';
    return expectOk(await request(`${base}/transaction/v1/retrieve`, { form: { key: demo.id, txnid: ref, amount, ...contact, hash: ezbApiHash([demo.id, ref, amount, contact.email, contact.phone], demo.secret) } }), 'retrieve').json<{ status: boolean; msg: { status?: string; easepayid?: string } | string }>();
  };
  const easebuzzId = async (ref: string) => {
    const body = await retrieve(ref);
    return typeof body.msg === 'string' ? '' : (body.msg.easepayid ?? '');
  };
  return {
    gateway: 'easebuzz',
    async createOrder(ref, amount) {
      const fields = { key: demo.id, txnid: ref, amount: paiseToRupeeString(amount), productinfo: 'compat', firstname: 'Compat', ...contact, surl: 'http://localhost:3000/s', furl: 'http://localhost:3000/f' };
      const body = expectOk(await request(`${base}/payment/initiateLink`, { form: { ...fields, hash: ezbRequestHash(fields, demo.secret) } }), 'initiateLink').json<{ status: number; data: string }>();
      if (body.status !== 1) throw new Error(`initiateLink failed: ${body.data}`);
      keys.set(ref, { access: body.data, amount: fields.amount });
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/easebuzz/${keys.get(ref)?.access ?? ''}`, outcome, method),
    async status(ref) {
      const body = await retrieve(ref);
      return normalizePayu(typeof body.msg === 'string' ? undefined : body.msg.status === 'userCancelled' ? 'failure' : body.msg.status);
    },
    async refund(ref, refundRef, amount) {
      const id = await easebuzzId(ref);
      const refundAmount = paiseToRupeeString(amount);
      const body = expectOk(await request(`${base}/transaction/v2/refund`, { form: { key: demo.id, merchant_refund_id: refundRef, easebuzz_id: id, refund_amount: refundAmount, hash: ezbApiHash([demo.id, refundRef, id, refundAmount], demo.secret) } }), 'refund').json<{ status: boolean; reason: string | null }>();
      if (!body.status) throw new Error(`refund failed: ${body.reason ?? ''}`);
    },
    async refundStatus(ref, refundRef) {
      const id = await easebuzzId(ref);
      const body = expectOk(await request(`${base}/refund/v1/retrieve`, { form: { key: demo.id, easebuzz_id: id, hash: ezbApiHash([demo.id, id], demo.secret) } }), 'refund status').json<{ refunds: { merchant_refund_id: string; refund_status: string }[] }>();
      return normalizeRefund(body.refunds.find((r) => r.merchant_refund_id === refundRef)?.refund_status ?? 'pending');
    },
  };
}

export function instamojoDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.instamojo;
  const requests = new Map<string, string>();
  const refunds = new Map<string, string>();
  let token: string | null = null;
  const auth = async () => {
    token ??= expectOk(await request(`${base}/oauth2/token/`, { form: { grant_type: 'client_credentials', client_id: demo.id, client_secret: demo.secret } }), 'token').json<{ access_token: string }>().access_token;
    return { authorization: `Bearer ${token}` };
  };
  const fetchRequest = async (ref: string) => expectOk(await request(`${base}/v2/payment_requests/${requests.get(ref) ?? ''}/`, { headers: await auth() }), 'request').json<{ status: string; payments: string[] }>();
  const lastPayment = async (ref: string) => {
    const uri = (await fetchRequest(ref)).payments[0];
    return uri ? expectOk(await request(uri.replace(/^https?:\/\/[^/]+/, base), { headers: await auth() }), 'payment').json<{ id: string; status: boolean; failure: object | null }>() : null;
  };
  return {
    gateway: 'instamojo',
    reference: (ref) => requests.get(ref) ?? ref,
    async createOrder(ref, amount) {
      const body = expectOk(await request(`${base}/v2/payment_requests/`, { headers: await auth(), json: { amount: paiseToRupeeString(amount), purpose: ref.slice(0, 30), buyer_name: 'Compat', email: 'compat@example.com' } }), 'create request').json<{ id: string }>();
      requests.set(ref, body.id);
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/instamojo/${requests.get(ref) ?? ''}`, outcome, method),
    async status(ref) {
      if ((await fetchRequest(ref)).status === 'Completed') return 'paid';
      const payment = await lastPayment(ref);
      if (!payment) return 'created';
      return payment.failure ? 'failed' : payment.status ? 'paid' : 'pending';
    },
    async refund(ref, refundRef, amount) {
      const payment = await lastPayment(ref);
      const body = expectOk(await request(`${base}/v2/payments/${payment?.id ?? ''}/refund/`, { headers: await auth(), json: { transaction_id: refundRef, type: 'QFL', body: 'compat', refund_amount: paiseToRupeeString(amount) } }), 'refund').json<{ refund: { id: string } }>();
      refunds.set(refundRef, body.refund.id);
    },
    async refundStatus(_ref, refundRef) {
      return normalizeRefund(expectOk(await request(`${base}/v2/refunds/${refunds.get(refundRef) ?? ''}/`, { headers: await auth() }), 'refund status').json<{ status: string }>().status);
    },
  };
}

export function juspayDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.juspay;
  const headers = { authorization: `Basic ${Buffer.from(`${demo.id}:`).toString('base64')}`, 'x-merchantid': demo.extra.merchantId };
  const pages = new Map<string, string>();
  const order = async (ref: string) => expectOk(await request(`${base}/juspay/orders/${ref}`, { headers }), 'order status').json<{ status: string; refunds: { unique_request_id: string; status: string }[] }>();
  return {
    gateway: 'juspay',
    async createOrder(ref, amount) {
      const body = expectOk(await request(`${base}/juspay/session`, { headers, json: { order_id: ref.slice(-21), amount: paiseToRupeeString(amount), customer_id: 'compat_1', payment_page_client_id: 'sandpay', action: 'paymentPage' } }), 'session').json<{ payment_links: { web: string } }>();
      pages.set(ref, new URL(body.payment_links.web).pathname);
    },
    reference: (ref) => ref.slice(-21),
    pay: (ref, outcome, method) => payHosted(base, pages.get(ref) ?? '', outcome, method),
    async status(ref) {
      return normalizeJuspay((await order(ref.slice(-21))).status);
    },
    async refund(ref, refundRef, amount) {
      expectOk(await request(`${base}/juspay/orders/${ref.slice(-21)}/refunds`, { headers, json: { unique_request_id: refundRef.slice(-40), amount: paiseToRupeeString(amount) } }), 'refund');
    },
    async refundStatus(ref, refundRef) {
      return normalizeRefund((await order(ref.slice(-21))).refunds.find((r) => r.unique_request_id === refundRef.slice(-40))?.status ?? 'pending');
    },
  };
}

export function pinelabsDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.pinelabs;
  const orders = new Map<string, { id: string; page: string }>();
  const refunds = new Map<string, string>();
  let token: string | null = null;
  const auth = async () => {
    token ??= expectOk(await request(`${base}/api/auth/v1/token`, { json: { client_id: demo.id, client_secret: demo.secret, grant_type: 'client_credentials' } }), 'token').json<{ access_token: string }>().access_token;
    return { authorization: `Bearer ${token}` };
  };
  return {
    gateway: 'pinelabs',
    async createOrder(ref, amount) {
      const body = expectOk(await request(`${base}/api/checkout/v1/orders`, { headers: await auth(), json: { merchant_order_reference: ref, order_amount: { value: amount, currency: 'INR' } } }), 'checkout order').json<{ order_id: string; redirect_url: string }>();
      orders.set(ref, { id: body.order_id, page: new URL(body.redirect_url).pathname });
    },
    pay: (ref, outcome, method) => payHosted(base, orders.get(ref)?.page ?? '', outcome, method),
    async status(ref) {
      const body = expectOk(await request(`${base}/api/pay/v1/orders/${orders.get(ref)?.id ?? ''}`, { headers: await auth() }), 'order').json<{ data: { status: string } }>();
      return normalizePinelabs(body.data.status);
    },
    async refund(ref, refundRef, amount) {
      const body = expectOk(await request(`${base}/api/pay/v1/refunds/${orders.get(ref)?.id ?? ''}`, { headers: await auth(), json: { merchant_order_reference: refundRef, refund_amount: { value: amount, currency: 'INR' } } }), 'refund').json<{ data: { order_id: string } }>();
      refunds.set(refundRef, body.data.order_id);
    },
    async refundStatus(_ref, refundRef) {
      return normalizeRefund(expectOk(await request(`${base}/api/pay/v1/refunds/${refunds.get(refundRef) ?? ''}`, { headers: await auth() }), 'refund status').json<{ data: { status: string } }>().data.status);
    },
  };
}

export function zaakpayDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.zaakpay;
  const signed = async (path: string, data: object, what: string) => {
    const json = JSON.stringify({ merchantIdentifier: demo.id, mode: '0', ...data });
    return expectOk(await request(`${base}${path}`, { form: { data: json, checksum: zpDataChecksum(json, demo.secret) } }), what);
  };
  const check = async (ref: string) => (await signed('/checkTxn?v=5', { orderDetail: { orderId: ref } }, 'checkTxn')).json<{ orders: { txnStatus?: string; refundDetails?: { merchantRefId: string; status: string }[] }[] }>().orders[0];
  return {
    gateway: 'zaakpay',
    async createOrder(ref, amount) {
      const fields = { merchantIdentifier: demo.id, orderId: ref, amount: String(amount), currency: 'INR', buyerEmail: 'compat@example.com', returnUrl: 'http://localhost:3000/zaakpay/return' };
      expectOk(await request(`${base}/api/paymentTransact/V8`, { form: { ...fields, checksum: zpFieldsChecksum(fields, demo.secret) } }), 'paymentTransact');
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/zaakpay/${ref}`, outcome, method),
    async status(ref) {
      return normalizeZaakpay((await check(ref))?.txnStatus);
    },
    async refund(ref, refundRef, amount) {
      const body = (await signed('/updateTxn', { updateDesired: 22, merchantRefId: refundRef, orderDetail: { orderId: ref, amount: String(amount) } }, 'updateTxn')).json<{ responseCode: string; responseDescription: string }>();
      if (body.responseCode !== '230') throw new Error(`refund failed: ${body.responseDescription}`);
    },
    async refundStatus(ref, refundRef) {
      const status = (await check(ref))?.refundDetails?.find((r) => r.merchantRefId === refundRef)?.status;
      return normalizeRefund(status === 'SUCCESS' ? 'SUCCESS' : status === 'FAILED' ? 'FAILED' : 'PENDING');
    },
  };
}

export function billdeskDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.billdesk;
  const orders = new Map<string, string>();
  const refunds = new Map<string, string>();
  let trace = 0;
  const call = async <T>(path: string, body: object, what: string): Promise<T> => {
    trace += 1;
    const response = expectOk(await request(`${base}/payments/ve1_2${path}`, { method: 'POST', headers: { 'content-type': 'application/jose', accept: 'application/jose', 'bd-traceid': `compat${String(trace)}`, 'bd-timestamp': '20261130120000' }, body: bdSign({ mercid: demo.id, ...body }, demo.extra.clientId, demo.secret) }), what);
    return bdDecode(response.text)?.payload as T;
  };
  return {
    gateway: 'billdesk',
    async createOrder(ref, amount) {
      const order = await call<{ bdorderid: string }>('/orders/create', { orderid: ref, amount: paiseToRupeeString(amount), currency: '356', ru: 'http://localhost:3000/billdesk/return', itemcode: 'DIRECT' }, 'orders/create');
      orders.set(ref, order.bdorderid);
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/billdesk/${orders.get(ref) ?? ''}`, outcome, method),
    async status(ref) {
      const response = await request(`${base}/payments/ve1_2/transactions/get`, { method: 'POST', headers: { 'content-type': 'application/jose', 'bd-traceid': 'compat-status', 'bd-timestamp': '1' }, body: bdSign({ mercid: demo.id, orderid: ref }, demo.extra.clientId, demo.secret) });
      if (response.status === 404) return 'created';
      return normalizeBilldesk((bdDecode(expectOk(response, 'transactions/get').text)?.payload as { auth_status?: string } | undefined)?.auth_status);
    },
    async refund(ref, refundRef, amount) {
      const txn = await call<{ transactionid: string }>('/transactions/get', { orderid: ref }, 'transactions/get');
      const refund = await call<{ refundid: string }>('/refunds/create', { transactionid: txn.transactionid, refund_amount: paiseToRupeeString(amount), merc_refund_ref_no: refundRef, currency: '356' }, 'refunds/create');
      refunds.set(refundRef, refund.refundid);
    },
    async refundStatus(_ref, refundRef) {
      const status = (await call<{ refund_status: string }>('/refunds/get', { refundid: refunds.get(refundRef) ?? '' }, 'refunds/get')).refund_status;
      return normalizeRefund(status === '0799' ? 'PROCESSED' : status === '0899' ? 'FAILED' : 'PENDING');
    },
  };
}

export function airpayDriver(base: string): Driver {
  const demo = toAirpay(DEMO_CREDENTIALS.airpay);
  const contact = { buyerEmail: 'compat@example.com', buyerPhone: '9999999999', buyerFirstName: 'Compat', buyerLastName: 'Suite' };
  // Airpay checksums include the date; take the server's from its Date header.
  const serverSeconds = async () => Math.floor(new Date((await request(`${base}/_sandpay/health`)).headers.get('date') ?? 0).getTime() / 1000);
  const signed = async (path: string, fields: Record<string, string>, parts: string[], what: string) => expectOk(await request(`${base}${path}`, { form: { ...fields, privatekey: apPrivateKey(demo), checksum: apChecksum(demo, parts, await serverSeconds()) } }), what);
  const field = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];
  const verify = async (ref: string) => (await signed('/order/verify.php', { mercid: demo.mercid, merchant_txnId: ref }, [demo.mercid, ref], 'verify')).text;
  return {
    gateway: 'airpay',
    async createOrder(ref, amount) {
      const fields = { mercid: demo.mercid, orderid: ref, amount: paiseToRupeeString(amount), currency: '356', isocurrency: 'INR', ...contact, returnUrl: 'http://localhost:3000/airpay/return' };
      await signed('/pay/index.php', fields, [contact.buyerEmail, contact.buyerFirstName, contact.buyerLastName, fields.amount, ref], 'pay/index.php');
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/airpay/${ref}`, outcome, method),
    async status(ref) {
      const xml = await verify(ref);
      return normalizeAirpay(field(xml, 'TRANSACTIONSTATUS'), field(xml, 'APTRANSACTIONID'));
    },
    async refund(ref, refundRef, amount) {
      const apId = field(await verify(ref), 'APTRANSACTIONID') ?? '';
      const rupees = paiseToRupeeString(amount);
      await signed('/order/refund.php', { mercid: demo.mercid, ap_transactionid: apId, amount: rupees, merchant_refund_id: refundRef }, [demo.mercid, apId, rupees], 'refund.php');
    },
    async refundStatus(ref, refundRef) {
      const xml = await verify(ref);
      const block = [...xml.matchAll(/<REFUND>(.*?)<\/REFUND>/g)].map((m) => m[1] ?? '').find((r) => field(r, 'MERCHANTREFUNDID') === refundRef) ?? '';
      const status = field(block, 'STATUS');
      return normalizeRefund(status === 'Refunded' ? 'PROCESSED' : status === 'Failed' ? 'FAILED' : 'PENDING');
    },
  };
}

export function stripeDriver(base: string): Driver {
  const auth = { authorization: `Bearer ${DEMO_CREDENTIALS.stripe.id}` };
  const intents = new Map<string, string>();
  const refunds = new Map<string, string>();
  const call = async <T>(method: 'GET' | 'POST', path: string, form: Record<string, string> | undefined, what: string) => expectOk(await request(`${base}/stripe/v1${path}`, { method, headers: auth, ...(form && { form }) }), what).json<T>();
  return {
    gateway: 'stripe',
    async createOrder(ref, amount) {
      const intent = await call<{ id: string }>('POST', '/payment_intents', { amount: String(amount), currency: 'inr', confirm: 'true', return_url: 'http://localhost:3000/stripe/return', 'metadata[order_id]': ref }, 'payment_intents');
      intents.set(ref, intent.id);
    },
    pay: (ref, outcome, method) => payHosted(base, `/_sandpay/pay/stripe/${intents.get(ref) ?? ''}`, outcome, method),
    async status(ref) {
      const intent = await call<{ status: string; last_payment_error: object | null }>('GET', `/payment_intents/${intents.get(ref) ?? ''}`, undefined, 'payment_intent');
      return normalizeStripe(intent.status, intent.last_payment_error !== null);
    },
    async refund(ref, refundRef, amount) {
      const refund = await call<{ id: string }>('POST', '/refunds', { payment_intent: intents.get(ref) ?? '', amount: String(amount), 'metadata[reference]': refundRef }, 'refunds');
      refunds.set(refundRef, refund.id);
    },
    async refundStatus(_ref, refundRef) {
      return normalizeRefund((await call<{ status: string }>('GET', `/refunds/${refunds.get(refundRef) ?? ''}`, undefined, 'refund')).status === 'succeeded' ? 'PROCESSED' : 'PENDING');
    },
  };
}

export function paypalDriver(base: string): Driver {
  const demo = DEMO_CREDENTIALS.paypal;
  const orders = new Map<string, { id: string; approve: string }>();
  const refunds = new Map<string, string>();
  const declined = new Set<string>();
  let token: string | null = null;
  const auth = async () => {
    token ??= expectOk(await request(`${base}/v1/oauth2/token`, { headers: { authorization: `Basic ${Buffer.from(`${demo.id}:${demo.secret}`).toString('base64')}` }, form: { grant_type: 'client_credentials' } }), 'oauth2/token').json<{ access_token: string }>().access_token;
    return { authorization: `Bearer ${token}` };
  };
  interface PaypalOrder { id: string; status: string; links: { rel: string; href: string }[]; purchase_units: { payments?: { captures: { id: string; status: string }[] } }[] }
  const get = async (ref: string) => expectOk(await request(`${base}/v2/checkout/orders/${orders.get(ref)?.id ?? ''}`, { headers: await auth() }), 'order').json<PaypalOrder>();
  return {
    gateway: 'paypal',
    async createOrder(ref, amount) {
      const order = expectOk(await request(`${base}/v2/checkout/orders`, { headers: await auth(), json: { intent: 'CAPTURE', purchase_units: [{ reference_id: ref, amount: { currency_code: 'INR', value: paiseToRupeeString(amount) } }], payment_source: { paypal: { experience_context: { return_url: 'http://localhost:3000/paypal/return', cancel_url: 'http://localhost:3000/paypal/cancel' } } } } }), 'create order').json<PaypalOrder>();
      orders.set(ref, { id: order.id, approve: new URL(order.links.find((l) => l.rel === 'payer-action')?.href ?? base).pathname });
    },
    async pay(ref, outcome, method) {
      await payHosted(base, orders.get(ref)?.approve ?? '', outcome, method);
      declined.delete(ref);
      // PayPal needs the merchant to capture an approved order before money moves; a declined
      // funding source comes back as 422 INSTRUMENT_DECLINED.
      if ((await get(ref)).status !== 'APPROVED') return;
      const capture = await request(`${base}/v2/checkout/orders/${orders.get(ref)?.id ?? ''}/capture`, { headers: await auth(), json: {} });
      if (capture.status === 422 && capture.text.includes('INSTRUMENT_DECLINED')) declined.add(ref);
      else expectOk(capture, 'capture');
    },
    async status(ref) {
      const order = await get(ref);
      return declined.has(ref) && order.status === 'PAYER_ACTION_REQUIRED' ? 'failed' : normalizePaypal(order.status, order.purchase_units[0]?.payments?.captures[0]?.status);
    },
    async refund(ref, refundRef, amount) {
      const capture = (await get(ref)).purchase_units[0]?.payments?.captures[0]?.id ?? '';
      const refund = expectOk(await request(`${base}/v2/payments/captures/${capture}/refund`, { headers: await auth(), json: { amount: { currency_code: 'INR', value: paiseToRupeeString(amount) }, invoice_id: refundRef } }), 'refund').json<{ id: string }>();
      refunds.set(refundRef, refund.id);
    },
    async refundStatus(_ref, refundRef) {
      return normalizeRefund(expectOk(await request(`${base}/v2/payments/refunds/${refunds.get(refundRef) ?? ''}`, { headers: await auth() }), 'refund status').json<{ status: string }>().status);
    },
  };
}

export const DRIVERS: Partial<Record<GatewayId, (base: string) => Driver>> = {
  razorpay: razorpayDriver,
  phonepe: phonepeDriver,
  cashfree: cashfreeDriver,
  payu: payuDriver,
  paytm: paytmDriver,
  ccavenue: ccavenueDriver,
  easebuzz: easebuzzDriver,
  instamojo: instamojoDriver,
  juspay: juspayDriver,
  pinelabs: pinelabsDriver,
  zaakpay: zaakpayDriver,
  billdesk: billdeskDriver,
  airpay: airpayDriver,
  stripe: stripeDriver,
  paypal: paypalDriver,
};
