// Builds the enabled gateway providers from the config. Razorpay keeps its own key
// handling; the others take credentials and the simulator odds.
import { GATEWAYS, type GatewayId, type Provider } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { airpayProvider } from '@sandpay/provider-airpay';
import { billdeskProvider } from '@sandpay/provider-billdesk';
import { cashfreeProvider } from '@sandpay/provider-cashfree';
import { ccavenueProvider } from '@sandpay/provider-ccavenue';
import { easebuzzProvider } from '@sandpay/provider-easebuzz';
import { instamojoProvider } from '@sandpay/provider-instamojo';
import { juspayProvider } from '@sandpay/provider-juspay';
import { paypalProvider } from '@sandpay/provider-paypal';
import { paytmProvider } from '@sandpay/provider-paytm';
import { payuProvider } from '@sandpay/provider-payu';
import { phonepeProvider } from '@sandpay/provider-phonepe';
import { pinelabsProvider } from '@sandpay/provider-pinelabs';
import { razorpayProvider } from '@sandpay/provider-razorpay';
import { stripeProvider } from '@sandpay/provider-stripe';
import { zaakpayProvider } from '@sandpay/provider-zaakpay';
import type { FastifyInstance } from 'fastify';
import type { SandPayConfig } from './config.ts';

export type GatewayProviders = Map<GatewayId, Provider<FastifyInstance>>;

/** Base paths each gateway's SDK should point at, for the banner, health and docs. */
export const GATEWAY_BASE_PATHS: Partial<Record<GatewayId, string>> = {
  razorpay: '/v1',
  phonepe: '/apis/pg-sandbox',
  cashfree: '/pg',
  payu: '/_payment',
  paytm: '/theia/api/v1',
  paypal: '/v2/checkout/orders',
  stripe: '/stripe/v1',
  airpay: '/pay/index.php',
  billdesk: '/payments/ve1_2',
  zaakpay: '/api/paymentTransact/V8',
  pinelabs: '/api',
  juspay: '/juspay',
  instamojo: '/v2',
  easebuzz: '/payment/initiateLink',
  ccavenue: '/transaction/transaction.do',
};

export function buildProviders(config: SandPayConfig, odds: () => OutcomeOdds | null, razorpay: Provider<FastifyInstance> = razorpayProvider): GatewayProviders {
  const common = { merchantName: config.merchantName, odds };
  const credentials = (gateway: keyof SandPayConfig['credentials']) => (config.credentials[gateway] ? { credentials: config.credentials[gateway] } : {});
  const factories = providerFactories(common, credentials, razorpay);
  return new Map(config.gateways.map((gateway) => {
    const factory = factories[gateway];
    if (!factory) throw new Error(`gateway ${gateway} is not available in this build`);
    return [gateway, factory()];
  }));
}

/** Gateways this build can emulate. */
/** Emulated gateways in GATEWAYS order (Indian first, then global). */
export const AVAILABLE_GATEWAYS = (): GatewayId[] => {
  const available = new Set(Object.keys(providerFactories({ merchantName: '', odds: () => null }, () => ({}), razorpayProvider)));
  return GATEWAYS.filter((g) => available.has(g));
};

function providerFactories(
  common: { merchantName: string; odds: () => OutcomeOdds | null },
  credentials: (gateway: keyof SandPayConfig['credentials']) => { credentials?: NonNullable<SandPayConfig['credentials'][keyof SandPayConfig['credentials']]> },
  razorpay: Provider<FastifyInstance>,
): Partial<Record<GatewayId, () => Provider<FastifyInstance>>> {
  return {
    razorpay: () => razorpay,
    phonepe: () => phonepeProvider({ ...common, ...credentials('phonepe') }),
    cashfree: () => cashfreeProvider({ ...common, ...credentials('cashfree') }),
    payu: () => payuProvider({ ...common, ...credentials('payu') }),
    paytm: () => paytmProvider({ ...common, ...credentials('paytm') }),
    paypal: () => paypalProvider({ ...common, ...credentials('paypal') }),
    stripe: () => stripeProvider({ ...common, ...credentials('stripe') }),
    airpay: () => airpayProvider({ ...common, ...credentials('airpay') }),
    billdesk: () => billdeskProvider({ ...common, ...credentials('billdesk') }),
    zaakpay: () => zaakpayProvider({ ...common, ...credentials('zaakpay') }),
    pinelabs: () => pinelabsProvider({ ...common, ...credentials('pinelabs') }),
    juspay: () => juspayProvider({ ...common, ...credentials('juspay') }),
    instamojo: () => instamojoProvider({ ...common, ...credentials('instamojo') }),
    easebuzz: () => easebuzzProvider({ ...common, ...credentials('easebuzz') }),
    ccavenue: () => ccavenueProvider({ ...common, ...credentials('ccavenue') }),
  };
}
