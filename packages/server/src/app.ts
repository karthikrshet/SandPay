// Wires core, a provider (Razorpay by default), checkout and webhooks into one Fastify app.
import { createEngine, createFileEventStore, createMemoryEventStore, createOffsetClock, createRandom, eventGateway, NO_API_FAULTS, type ApiFaults, type Engine, type GatewayId, type Provider, type ProviderContext, type WebhookFormat } from '@sandpay/core';
import { mergeFaults, outageFaults, type OutageMode, type OutcomeOdds } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import { razorpayProvider } from '@sandpay/provider-razorpay';
import { createDispatcher, type Dispatcher, type Sender, type WebhookTarget } from '@sandpay/webhooks';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdminAuth, type AdminAuth } from './admin/auth.ts';
import { dashboard } from './admin/dashboard.ts';
import { adminApi } from './admin/routes.ts';
import { defaultCheckoutScript, withConfig, type CheckoutScriptLoader } from './checkout-script.ts';
import { resolveConfig, type SandPayConfig } from './config.ts';
import { chaosTick, eventFaults } from './chaos.ts';
import { buildProviders, GATEWAY_BASE_PATHS, type GatewayProviders } from './gateways.ts';
import { attachRequestLog, type LogSink } from './request-log.ts';

export interface SandPay {
  app: FastifyInstance;
  engine: Engine;
  dispatcher: Dispatcher;
  config: SandPayConfig;
  /** Live list; edit it to add or remove webhook targets at runtime. */
  webhookTargets: WebhookTarget[];
  /** Session token for the dashboard and the CLI. */
  adminAuth: AdminAuth;
  /** The emulated gateways, by id. */
  providers: GatewayProviders;
  /** Current outage mode per gateway ('up' when absent); change with setOutage. */
  outages: Map<GatewayId, OutageMode>;
  setOutage(gateway: GatewayId, mode: OutageMode): void;
  /** Live simulator odds (null = always succeed); change with setOdds. */
  odds(): OutcomeOdds | null;
  setOdds(odds: OutcomeOdds | null): void;
  /** The link to print: opens the dashboard and stores the session cookie. */
  dashboardUrl(baseUrl: string): string;
  /** Starts listening and the scheduler; resolves to the base URL. */
  listen(): Promise<string>;
  /** Runs due engine work and sends due webhooks once (tests use this instead of the timer). */
  tick(): Promise<void>;
  close(): Promise<void>;
}

export interface SandPayDependencies {
  /** Replaces the HTTP sender for webhooks (tests). */
  send?: Sender;
  checkoutScript?: CheckoutScriptLoader;
  /** Directory with the built dashboard (index.html, assets/). */
  dashboardDir?: string | null;
  /** Fixed dashboard session token, for browser tests. Random when omitted. */
  adminToken?: string;
  /** Directory of gallery scenarios; the scenarios package's own gallery when omitted. */
  galleryDir?: string;
  /** Replaces the Razorpay provider (tests). Other gateways come from config.gateways. */
  provider?: Provider<FastifyInstance>;
  /** Where --log lines go; stdout when omitted. */
  log?: LogSink;
  /** Requests per minute per client before 429s (tests). */
  rateLimitPerMinute?: number;
}

/**
 * Far above what a test suite sends on loopback; it only stops a runaway loop or, with
 * --allow-public, a flood from the network. The dashboard login has its own, stricter limit.
 */
export const RATE_LIMIT_PER_MINUTE = 6000;

/** Finds the built dashboard next to the @sandpay/dashboard package, if installed and built. */
export function findDashboardDir(): string | null {
  try {
    const dir = join(dirname(fileURLToPath(import.meta.resolve('@sandpay/dashboard/package.json'))), 'dist');
    return existsSync(join(dir, 'index.html')) ? dir : null;
  } catch {
    return null;
  }
}

export const INTERNAL_PREFIX = '/_sandpay';
const TICK_MS = 1000;

export async function createSandPay(overrides: Partial<SandPayConfig> = {}, deps: SandPayDependencies = {}): Promise<SandPay> {
  const config = resolveConfig(overrides);
  const engine = createEngine({
    // Real time plus an offset, so `time advance` works on a running server.
    clock: createOffsetClock(),
    random: createRandom(config.seed ?? undefined),
    store: config.persist ? createFileEventStore(config.persist) : createMemoryEventStore(),
    config: {
      autoCapture: config.autoCapture,
      refundDelaySeconds: { normal: config.refundDelaySeconds, optimum: Math.min(1, config.refundDelaySeconds) },
      settlementDays: config.settlementDays,
    },
  });

  // Known once listening; used for payment link short_url values inside webhooks.
  let publicUrl = `http://${config.host}:${config.port}`;
  const webhookTargets: WebhookTarget[] = config.webhooks.map((w, i) => ({ id: `wh_${i + 1}`, url: w.url, secret: w.secret, events: w.events ?? null, ...(w.gateway && w.gateway !== 'razorpay' && { gateway: w.gateway }) }));
  let odds: OutcomeOdds | null = config.odds;
  const outages = new Map<GatewayId, OutageMode>(Object.entries(config.outages) as [GatewayId, OutageMode][]);
  const providers = buildProviders(config, () => odds, deps.provider ?? razorpayProvider);
  const apiFaults: ApiFaults = { ...NO_API_FAULTS, ...config.apiFaults };
  const providerContext: ProviderContext = {
    engine,
    keys: config.keys,
    accountId: config.accountId,
    publicUrl: () => publicUrl,
    allowedOrigins: config.allowedOrigins,
    apiFaults: () => apiFaults,
    random: createRandom(config.seed === null ? undefined : `${config.seed}:api`),
  };
  const formats = Object.fromEntries([...providers].map(([gateway, provider]) => [gateway, provider.webhookFormat(providerContext)])) as Partial<Record<GatewayId, WebhookFormat>>;
  // Single-gateway fallback for events no target gateway claims (Razorpay when enabled).
  const fallbackFormat = formats.razorpay ?? Object.values(formats)[0];
  if (!fallbackFormat) throw new Error('no gateway provider is enabled');
  const dispatcher = createDispatcher({
    format: fallbackFormat,
    formats,
    routeEvent: eventGateway,
    eventTargets: (event) => providers.get(eventGateway(event))?.callbackTargets?.(event, providerContext) ?? [],
    eventFaults: (event) => eventFaults(engine, event),
    targets: () => webhookTargets,
    clock: engine.clock,
    random: createRandom(config.seed === null ? undefined : `${config.seed}:webhooks`),
    newId: (prefix) => engine.newId(prefix),
    faults: config.faults,
    ...(deps.send && { send: deps.send }),
  });

  // With --persist, the delivery log (and open retries) survives restarts too.
  const deliveriesFile = config.persist ? `${config.persist}.deliveries.json` : null;
  if (deliveriesFile && existsSync(deliveriesFile)) {
    try {
      dispatcher.restore(JSON.parse(readFileSync(deliveriesFile, 'utf8')) as Parameters<Dispatcher['restore']>[0]);
    } catch {
      // A corrupt delivery log is not worth refusing to start over; it is rebuilt from now on.
    }
  }
  let saveTimer: NodeJS.Timeout | null = null;
  const saveDeliveries = (): void => {
    if (!deliveriesFile) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    writeFileSync(`${deliveriesFile}.tmp`, JSON.stringify(dispatcher.snapshot()));
    renameSync(`${deliveriesFile}.tmp`, deliveriesFile);
  };
  if (deliveriesFile) {
    dispatcher.subscribe(() => {
      saveTimer ??= setTimeout(saveDeliveries, 200);
    });
  }

  // Chaos and scheduled payment resolutions run inside engine.tick(), so time travel
  // (engine.advanceTime) applies them too.
  engine.beforeTick(() => chaosTick(engine));
  const tick = async (): Promise<void> => {
    engine.tick();
    await dispatcher.tick();
  };
  engine.subscribe((event) => {
    if (dispatcher.enqueue(event).length > 0) void dispatcher.tick();
  });
  engine.onReset(() => dispatcher.clear());

  // No request logging by default: requests carry keys, and users run this on their laptops.
  const app = Fastify({ logger: false });
  if (config.log) attachRequestLog(app, deps.log ?? ((line) => process.stdout.write(`${line}\n`)));
  await app.register(rateLimit, { global: true, max: deps.rateLimitPerMinute ?? RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' });
  await app.register(hostedAssets);
  // Each gateway sees the server-wide API faults plus its own outage mode.
  for (const [gateway, provider] of providers) {
    await provider.register(app, { ...providerContext, apiFaults: () => mergeFaults(apiFaults, outageFaults(outages.get(gateway))) });
  }
  // A gateway that is down also refuses its pay page and checkout, like a real outage.
  app.addHook('onRequest', (request, reply, next) => {
    const match = /^\/_sandpay\/(?:pay\/([a-z]+)\/(?!assets)|checkout\/pay)/.exec(request.url);
    const gateway = (match?.[1] ?? (match ? 'razorpay' : null)) as GatewayId | null;
    if (gateway && outages.get(gateway) === 'down') {
      void reply.code(503).type('text/html; charset=utf-8').send(`<!doctype html><title>Gateway down · SandPay</title><link rel="stylesheet" href="/_sandpay/pay/assets/pay.css"><main class="sp-card"><h1>${gateway} is down</h1><p class="sp-muted">SandPay outage mode is on for this gateway. Try another gateway or turn the outage off in the dashboard.</p></main>`);
      return;
    }
    next();
  });

  let checkoutScript: Promise<string> | null = null;
  const loadScript = deps.checkoutScript ?? defaultCheckoutScript;
  app.get('/v1/checkout.js', async (_request, reply) => {
    checkoutScript ??= loadScript().then((code) => withConfig(code, config.allowedOrigins));
    return reply.type('application/javascript; charset=utf-8').header('cache-control', 'no-store').send(await checkoutScript);
  });

  const adminAuth = createAdminAuth(config.dashboardPassword, deps.adminToken);
  await app.register(adminApi, { prefix: `${INTERNAL_PREFIX}/api`, engine, dispatcher, webhookTargets, auth: adminAuth, accountId: config.accountId, keys: config.keys, apiFaults, gateways: [...providers.keys()].map((id) => ({ id, basePath: GATEWAY_BASE_PATHS[id] ?? '/' })), gatewayEvents: Object.fromEntries(Object.entries(formats).map(([id, f]) => [id, f.events])), odds: { get: () => odds, set: (next) => (odds = next) }, outages: { get: (id) => outages.get(id) ?? 'up', set: (id, mode) => (mode === 'up' ? outages.delete(id) : outages.set(id, mode)) }, ...(deps.galleryDir && { galleryDir: deps.galleryDir }) });
  await app.register(dashboard, { auth: adminAuth, dashboardDir: deps.dashboardDir === undefined ? findDashboardDir() : deps.dashboardDir });

  app.get(`${INTERNAL_PREFIX}/health`, (_request, reply) =>
    reply.send({ ok: true, name: 'SandPay', time: engine.now(), gateways: [...providers.keys()].map((id) => ({ id, basePath: GATEWAY_BASE_PATHS[id] ?? '/' })) }),
  );

  let timer: NodeJS.Timeout | null = null;
  app.addHook('onClose', (_instance, done) => {
    if (timer) clearInterval(timer);
    timer = null;
    if (saveTimer) saveDeliveries();
    done();
  });

  return {
    app,
    engine,
    dispatcher,
    config,
    webhookTargets,
    adminAuth,
    providers,
    outages,
    setOutage(gateway, mode) {
      if (mode === 'up') outages.delete(gateway);
      else outages.set(gateway, mode);
    },
    odds: () => odds,
    setOdds(next) {
      odds = next;
    },
    dashboardUrl: (baseUrl) => `${baseUrl}/?token=${adminAuth.token}`,
    tick,
    async listen() {
      const address = await app.listen({ port: config.port, host: config.host });
      publicUrl = address.replace('[::1]', 'localhost');
      timer = setInterval(() => void tick(), TICK_MS);
      timer.unref();
      return address.replace('[::1]', 'localhost');
    },
    close: () => app.close(),
  };
}
