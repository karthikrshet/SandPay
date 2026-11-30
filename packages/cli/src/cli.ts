// `sandpay` commands. main() returns an exit code; `start` also returns the running
// server so tests (and embedders) can stop it.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createSandPay, DEFAULT_WEBHOOK_SECRET, loadRecording, replayEvents, type SandPay, type SandPayDependencies } from '@sandpay/server';
import { banner, createStyle } from './banner.ts';
import { parseGateways, parseStartOptions, UsageError } from './options.ts';
import { adminHooks, formatMatrix, runCompatSuite } from '@sandpay/compat';
import type { GatewayId } from '@sandpay/core';
import { callServer, readSession, removeSession, writeSession } from './session.ts';

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  color: boolean;
}

export interface Result {
  code: number;
  server?: SandPay;
  /** Stops a started server and removes its session file. */
  stop?: () => Promise<void>;
}

export const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

export const HELP = `SandPay — 15 payment gateways on localhost: Razorpay, PhonePe, Cashfree, PayU, Paytm, CCAvenue,
Easebuzz, Instamojo, Juspay, Pine Labs, Zaakpay, BillDesk, Airpay, Stripe and PayPal.

Usage
  sandpay [start] [options]        start the server (default command)
  sandpay status [--port N]        show what a running server holds
  sandpay reset [--port N]         delete all data in a running server
  sandpay time [--port N]          show emulator time
  sandpay time advance <duration>  fast-forward, e.g. 1h, 3d, 1w [--port N]
  sandpay scenario list            list the built-in scenario gallery [--port N]
  sandpay scenario run <file|id>   run a YAML scenario on a running server [--port N]
  sandpay replay <session.jsonl> --webhook <url> [--webhook-secret s] [--events a,b]
                                    re-send a recorded session's webhooks; exit 1 on any failure
  sandpay compat [-g list] [--scenario id]
                                    check every gateway agrees on the same payment stories
                                    [--port N]; exit 1 on any difference
  sandpay help | --version

Start options
  -p, --port <n>              port (default 4010)
      --host <addr>           bind address (default 127.0.0.1)
      --allow-public          allow a non-loopback --host (needs --dashboard-password)
      --dashboard-password <p>
  -g, --gateways <list>       gateways to emulate: razorpay,phonepe,cashfree,payu,paytm or all (default all)
      --odds <weights>        payment simulator, e.g. success=0.8,pending=0.1,failure=0.1
      --merchant-name <name>  shown on hosted pay pages
      --outage <g=mode,…>     start gateways degraded or down, e.g. phonepe=down
      --key <id:secret>       Razorpay API key, repeatable (default rzp_test_SandPayDemo001)
      --webhook <url>         webhook target, repeatable
      --webhook-secret <s>    secret for X-Razorpay-Signature (default sandpay_webhook_secret)
      --webhook-events <a,b>  only these events
      --webhook-gateway <g>   which gateway's webhooks the --webhook URLs receive (default razorpay)
      --fault <name=value>    webhooks: duplicate=0.2, out-of-order=0.2, unsigned=0.1, delay=500
                              API: rate-limit=0.1, server-error=0.05, reset=0.05, api-delay=300
      --no-auto-capture       stop successful payments at authorized
      --refund-delay <s>      seconds before refunds are processed (default 5)
      --settlement-days <n>   days from capture to settlement (default 2)
      --persist <file>        keep data in a JSONL event log between runs
      --record <file>         same as --persist; record a session to replay later
      --seed <value>          deterministic ids
      --allowed-origin <url>  allow checkout on a non-localhost origin, repeatable
      --config <file>         JSON config (default ./sandpay.config.json if present)
      --open                  open the dashboard in a browser
      --log                   print one line per request (no secrets, headers or bodies)

Environment: SANDPAY_PORT, SANDPAY_HOST, SANDPAY_SEED, SANDPAY_PERSIST,
SANDPAY_GATEWAYS, SANDPAY_ODDS, SANDPAY_KEY_ID + SANDPAY_KEY_SECRET,
SANDPAY_WEBHOOK_URL + SANDPAY_WEBHOOK_SECRET.

SandPay never moves money and is not affiliated with any payment gateway.`;

/** In the published package, the dashboard and checkout.js ship in dist/assets. */
export function bundledAssets(assetsDir = fileURLToPath(new URL('./assets/', import.meta.url))): SandPayDependencies {
  const checkout = `${assetsDir}checkout.js`;
  if (!existsSync(checkout)) return {};
  return { dashboardDir: `${assetsDir}dashboard`, galleryDir: `${assetsDir}scenarios`, checkoutScript: () => readFile(checkout, 'utf8') };
}

function openBrowser(url: string): void {
  const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => undefined).unref();
}

async function start(argv: string[], io: Io): Promise<Result> {
  const options = parseStartOptions(argv, io.env, io.cwd);
  if (options.help) {
    io.out(HELP);
    return { code: 0 };
  }
  // Public binding needs a dashboard password; generate one rather than refuse (Docker).
  let generatedPassword: string | null = null;
  if (options.config.allowPublic && !options.config.dashboardPassword) {
    generatedPassword = randomBytes(12).toString('base64url');
    options.config.dashboardPassword = generatedPassword;
  }
  const server = await createSandPay(options.config, bundledAssets());
  const url = await server.listen();
  const port = Number(new URL(url).port);
  try {
    writeSession(port, { url, token: server.adminAuth.token, pid: process.pid }, io.env);
  } catch (error) {
    // Read-only filesystems (containers) cannot keep a session file; only the CLI helpers need it.
    io.err(`sandpay: could not write the session file (${error instanceof Error ? error.message : String(error)}); status/reset/time/scenario commands will not find this server.`);
  }
  const dashboardUrl = server.dashboardUrl(url);
  io.out(banner({ version: VERSION, url, dashboardUrl, config: server.config, generatedPassword }, createStyle(io.color)));
  if (options.open) openBrowser(dashboardUrl);
  const stop = async () => {
    removeSession(port, io.env);
    await server.close();
  };
  return { code: 0, server, stop };
}

function portOf(argv: string[], io: Io): { port: number; rest: string[] } {
  const { values, positionals } = parseArgs({ args: argv, options: { port: { type: 'string', short: 'p' } }, allowPositionals: true, strict: true });
  const port = Number(values.port ?? io.env.SANDPAY_PORT ?? 4010);
  if (!Number.isInteger(port)) throw new UsageError('--port must be a number');
  return { port, rest: positionals };
}

async function status(argv: string[], io: Io): Promise<Result> {
  const { port } = portOf(argv, io);
  const session = readSession(port, io.env);
  const info = await callServer<{ accountId: string; eventCount: number; time: number; autoCapture: boolean }>(session, '/session');
  const orders = await callServer<{ items: unknown[] }>(session, '/orders');
  const payments = await callServer<{ items: unknown[] }>(session, '/payments');
  io.out(`SandPay at ${session.url}\n  orders ${orders.items.length} · payments ${payments.items.length} · events ${info.eventCount}\n  emulator time ${new Date(info.time * 1000).toISOString()}`);
  return { code: 0 };
}

async function reset(argv: string[], io: Io): Promise<Result> {
  const { port } = portOf(argv, io);
  await callServer(readSession(port, io.env), '/reset', { method: 'POST' });
  io.out('All SandPay data deleted.');
  return { code: 0 };
}

async function time(argv: string[], io: Io): Promise<Result> {
  const { port, rest } = portOf(argv, io);
  const session = readSession(port, io.env);
  if (rest[0] === 'advance') {
    if (!rest[1]) throw new UsageError('usage: sandpay time advance <duration>, e.g. 3d');
    const result = await callServer<{ now: number; processed: number }>(session, '/time/advance', { method: 'POST', body: { duration: rest[1] } });
    io.out(`Emulator time is now ${new Date(result.now * 1000).toISOString()} (${result.processed} scheduled change(s) ran).`);
    return { code: 0 };
  }
  if (rest.length > 0) throw new UsageError(`unknown time command "${rest[0] ?? ''}"`);
  const result = await callServer<{ now: number; offsetMs: number }>(session, '/time');
  io.out(`Emulator time ${new Date(result.now * 1000).toISOString()} (${(result.offsetMs / 3_600_000).toFixed(1)} h ahead of real time).`);
  return { code: 0 };
}

interface ScenarioRun {
  name: string;
  ok: boolean;
  steps: { at: string; step: string; ok: boolean; detail: string }[];
  checks: { name: string; ok: boolean; detail: string }[];
  summary: Record<string, Record<string, number>>;
}

async function scenario(argv: string[], io: Io): Promise<Result> {
  const { port, rest } = portOf(argv, io);
  const session = readSession(port, io.env);
  const [action, target] = rest;
  if (action === 'list') {
    const { items } = await callServer<{ items: { id: string; name: string; description: string }[] }>(session, '/scenarios');
    io.out(items.map((s) => `${s.id.padEnd(34)} ${s.name}`).join('\n'));
    return { code: 0 };
  }
  if (action !== 'run' || !target) throw new UsageError('usage: sandpay scenario run <file.yaml | gallery-id>, or sandpay scenario list');
  const file = resolve(io.cwd, target);
  const body = existsSync(file) ? { yaml: readFileSync(file, 'utf8') } : { id: target };
  const result = await callServer<ScenarioRun>(session, '/scenarios/run', { method: 'POST', body });
  const style = createStyle(io.color);
  const mark = (ok: boolean) => (ok ? style.blue('✓') : style.red('✗'));
  const lines = [style.bold(result.name)];
  for (const step of result.steps) lines.push(`  ${mark(step.ok)} ${step.at.padEnd(8)} ${step.step.padEnd(14)} ${step.detail}`);
  for (const check of result.checks) lines.push(`  ${mark(check.ok)} expect ${check.name}: ${check.detail}`);
  const counts = Object.entries(result.summary)
    .filter(([, byStatus]) => Object.keys(byStatus).length > 0)
    .map(([kind, byStatus]) => `${kind} ${Object.entries(byStatus).map(([s, n]) => `${n} ${s}`).join(', ')}`);
  if (counts.length) lines.push(style.dim(`  ${counts.join(' · ')}`));
  lines.push(result.ok ? 'Scenario passed.' : style.red('Scenario failed.'));
  io.out(lines.join('\n'));
  return { code: result.ok ? 0 : 1 };
}

async function compat(argv: string[], io: Io): Promise<Result> {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { port: { type: 'string', short: 'p' }, gateways: { type: 'string', short: 'g' }, scenario: { type: 'string', multiple: true } }, strict: true, allowPositionals: false }));
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const port = Number(values.port ?? io.env.SANDPAY_PORT ?? 4010);
  if (!Number.isInteger(port)) throw new UsageError('--port must be a number');
  const session = readSession(port, io.env);
  const health = (await (await fetch(`${session.url}/_sandpay/health`)).json()) as { gateways?: { id: GatewayId }[] };
  const enabled = health.gateways?.map((g) => g.id) ?? ['razorpay'];
  const gateways = values.gateways ? parseGateways(values.gateways).filter((g) => enabled.includes(g)) : enabled;
  if (gateways.length === 0) throw new UsageError(`none of those gateways is enabled on this server (enabled: ${enabled.join(', ')})`);
  const style = createStyle(io.color);
  io.out(style.dim(`Running the compatibility suite on ${gateways.join(', ')} at ${session.url}…`));
  const results = await runCompatSuite({
    baseUrl: session.url,
    gateways,
    hooks: adminHooks(session.url, session.token),
    ...(values.scenario?.length && { scenarios: values.scenario }),
  });
  io.out(formatMatrix(results));
  return { code: results.every((r) => r.ok) ? 0 : 1 };
}

async function replay(argv: string[], io: Io): Promise<Result> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { webhook: { type: 'string' }, 'webhook-secret': { type: 'string' }, events: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const file = positionals[0];
  if (!file || !values.webhook) throw new UsageError('usage: sandpay replay <session.jsonl> --webhook <url> [--webhook-secret s] [--events a,b]');
  const path = resolve(io.cwd, file);
  if (!existsSync(path)) throw new UsageError(`recording not found: ${path}`);
  const events = values.events?.split(',').map((e) => e.trim()).filter(Boolean);
  const result = await replayEvents(loadRecording(path), {
    url: values.webhook,
    secret: values['webhook-secret'] ?? DEFAULT_WEBHOOK_SECRET,
    ...(events?.length && { events }),
  });
  const style = createStyle(io.color);
  const lines = result.deliveries.map((d) => {
    const last = d.attempts.at(-1);
    const ok = d.status === 'delivered';
    return `  ${ok ? style.blue('✓') : style.red('✗')} ${d.event.padEnd(28)} ${String(last?.statusCode ?? last?.error ?? '')}`;
  });
  lines.push(`${result.delivered}/${result.total} webhook(s) delivered to ${values.webhook}.`);
  io.out(lines.join('\n'));
  return { code: result.failed.length === 0 ? 0 : 1 };
}

export async function main(argv: string[], io: Io): Promise<Result> {
  const [first, ...rest] = argv;
  try {
    switch (first) {
      case undefined:
        return await start([], io);
      case 'start':
        return await start(rest, io);
      case 'status':
        return await status(rest, io);
      case 'reset':
        return await reset(rest, io);
      case 'time':
        return await time(rest, io);
      case 'scenario':
        return await scenario(rest, io);
      case 'replay':
        return await replay(rest, io);
      case 'compat':
        return await compat(rest, io);
      case 'help':
      case '--help':
      case '-h':
        io.out(HELP);
        return { code: 0 };
      case '--version':
      case '-v':
        io.out(VERSION);
        return { code: 0 };
      default:
        if (first.startsWith('-')) return await start(argv, io);
        throw new UsageError(`unknown command "${first}". Run sandpay help.`);
    }
  } catch (error) {
    if (error instanceof UsageError || (error instanceof Error && error.name === 'ConfigError')) {
      io.err(`sandpay: ${error.message}`);
      return { code: 2 };
    }
    throw error;
  }
}
