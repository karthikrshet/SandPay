// Webhook dispatcher: one delivery per event per target, retries with backoff, a
// delivery log, manual replay, and failure injection (duplicates, reordering,
// delays, missing signatures) so apps can be tested against messy delivery.
import type { AnyEvent, Clock, Random, WebhookFormat } from '@sandpay/core';
import { httpSender, isSuccess, type Sender } from './sender.ts';

export interface WebhookTarget {
  id: string;
  url: string;
  secret: string;
  /** Only these event names; all when empty or missing. */
  events?: readonly string[] | null;
  enabled?: boolean;
  /** The gateway whose events (and signature scheme) this target receives. Razorpay when omitted. */
  gateway?: string;
}

/** Per-event overrides used by chaos presets: lose the webhook, or send it twice. */
export interface EventFaults {
  drop?: boolean;
  duplicate?: boolean;
  /** Hold every delivery for this event back, e.g. so a browser redirect wins the race. */
  delayMs?: number;
}

export interface FaultConfig {
  /** Probability (0–1) that a delivery is sent twice with the same event id. */
  duplicateRate: number;
  /** Probability that a delivery is held back so later events overtake it. */
  outOfOrderRate: number;
  /** Extra delay before every first attempt, in ms. */
  delayMs: number;
  /** Probability that the signature header is left out. */
  unsignedRate: number;
}

export const NO_FAULTS: FaultConfig = { duplicateRate: 0, outOfOrderRate: 0, delayMs: 0, unsignedRate: 0 };
/** How long an out-of-order delivery is held back. */
export const OUT_OF_ORDER_HOLD_MS = 3000;
/** Delays before attempts 2..5. Five attempts in total, then the delivery fails. */
export const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [5_000, 30_000, 120_000, 600_000];

export type DeliveryNote = 'duplicate' | 'out-of-order' | 'unsigned' | 'delayed' | 'replay';
export type DeliveryStatus = 'pending' | 'retrying' | 'delivered' | 'failed';

export interface DeliveryAttempt {
  at: number;
  requestHeaders: Record<string, string>;
  statusCode: number | null;
  latencyMs: number | null;
  responseBody: string;
  error: string | null;
}

export interface Delivery {
  id: string;
  eventId: string;
  event: string;
  targetId: string;
  /** Gateway of the target; Razorpay when omitted. */
  gateway?: string;
  url: string;
  /** Exact bytes sent; the signature covers these. */
  body: string;
  signed: boolean;
  status: DeliveryStatus;
  attempts: DeliveryAttempt[];
  createdAt: number;
  nextAttemptAt: number | null;
  notes: DeliveryNote[];
}

export interface DispatcherOptions {
  format: WebhookFormat;
  targets: () => readonly WebhookTarget[];
  clock: Clock;
  random: Random;
  newId: (prefix: string) => string;
  send?: Sender;
  retryDelaysMs?: readonly number[];
  faults?: Partial<FaultConfig>;
  /** Finished deliveries kept in the log. */
  maxLog?: number;
  /**
   * Multi-gateway mode: one format per gateway, and the gateway each event belongs to.
   * A target only receives events of its own gateway, signed with that gateway's scheme.
   */
  formats?: Readonly<Record<string, WebhookFormat>>;
  routeEvent?: (event: AnyEvent) => string;
  /** Per-request callback URLs (Cashfree notify_url, Paytm/PhonePe callbacks) for one event. */
  eventTargets?: (event: AnyEvent) => readonly WebhookTarget[];
  /** Chaos hooks per event; applied on top of the global fault rates. */
  eventFaults?: (event: AnyEvent) => EventFaults;
}

export type DeliveryListener = (delivery: Delivery) => void;

export function createDispatcher(options: DispatcherOptions) {
  const send = options.send ?? httpSender;
  const retryDelays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const maxLog = options.maxLog ?? 1000;
  const deliveries = new Map<string, Delivery>();
  const listeners = new Set<DeliveryListener>();
  let faults: FaultConfig = { ...NO_FAULTS, ...options.faults };
  let running: Promise<number> | null = null;
  // Targets that came with an event (per-order callback URLs), kept so retries can find them.
  const adhoc = new Map<string, WebhookTarget>();
  const DEFAULT_GATEWAY = 'razorpay';
  const gatewayOfTarget = (target: WebhookTarget): string => target.gateway ?? DEFAULT_GATEWAY;
  const formatFor = (gateway: string | undefined): WebhookFormat => options.formats?.[gateway ?? DEFAULT_GATEWAY] ?? options.format;
  const findTarget = (id: string): WebhookTarget | undefined => options.targets().find((t) => t.id === id) ?? adhoc.get(id);

  const notify = (delivery: Delivery): void => {
    for (const listener of listeners) listener(delivery);
  };
  const roll = (rate: number): boolean => rate > 0 && options.random.next() < rate;
  const isOpen = (d: Delivery): boolean => d.status === 'pending' || d.status === 'retrying';

  function trim(): void {
    if (deliveries.size <= maxLog) return;
    for (const [id, delivery] of deliveries) {
      if (deliveries.size <= maxLog) break;
      if (!isOpen(delivery)) deliveries.delete(id);
    }
  }

  function create(target: WebhookTarget, eventId: string, event: string, body: string, init: { signed: boolean; dueAt: number; notes: DeliveryNote[] }): Delivery {
    const delivery: Delivery = {
      id: options.newId('whd'),
      eventId,
      event,
      targetId: target.id,
      ...(target.gateway && { gateway: target.gateway }),
      url: target.url,
      body,
      signed: init.signed,
      status: 'pending',
      attempts: [],
      createdAt: options.clock.now(),
      nextAttemptAt: init.dueAt,
      notes: init.notes,
    };
    deliveries.set(delivery.id, delivery);
    trim();
    notify(delivery);
    return delivery;
  }

  async function attempt(delivery: Delivery): Promise<void> {
    const target = findTarget(delivery.targetId);
    const record: DeliveryAttempt = { at: options.clock.now(), requestHeaders: {}, statusCode: null, latencyMs: null, responseBody: '', error: null };
    let ok = false;
    if (!target) {
      record.error = 'webhook target was removed';
    } else {
      record.requestHeaders = formatFor(delivery.gateway).headers(delivery.body, target.secret, delivery.eventId, { signed: delivery.signed });
      try {
        const result = await send({ url: delivery.url, headers: record.requestHeaders, body: delivery.body });
        Object.assign(record, { statusCode: result.statusCode, latencyMs: result.latencyMs, responseBody: result.responseBody });
        ok = isSuccess(result.statusCode);
      } catch (error) {
        record.error = error instanceof Error ? error.message : String(error);
      }
    }
    delivery.attempts.push(record);
    const retryIn = target ? retryDelays[delivery.attempts.length - 1] : undefined;
    if (ok) {
      delivery.status = 'delivered';
      delivery.nextAttemptAt = null;
    } else if (retryIn !== undefined) {
      delivery.status = 'retrying';
      delivery.nextAttemptAt = options.clock.now() + retryIn;
    } else {
      delivery.status = 'failed';
      delivery.nextAttemptAt = null;
    }
    notify(delivery);
  }

  const dispatcher = {
    /** Queues deliveries for an engine event. Returns the deliveries created. */
    enqueue(event: AnyEvent): Delivery[] {
      const eventGateway = options.routeEvent?.(event) ?? DEFAULT_GATEWAY;
      const chaos = options.eventFaults?.(event) ?? {};
      if (chaos.drop) return [];
      const messages = new Map<string, { name: string; body: string } | null>();
      const messageFor = (gateway: string) => {
        if (!messages.has(gateway)) {
          const message = formatFor(gateway).format(event);
          messages.set(gateway, message ? { name: message.name, body: message.rawBody ?? JSON.stringify(message.payload) } : null);
        }
        return messages.get(gateway) ?? null;
      };
      const extra = options.eventTargets?.(event) ?? [];
      for (const target of extra) adhoc.set(target.id, target);
      const now = options.clock.now();
      const created: Delivery[] = [];
      for (const target of [...options.targets(), ...extra]) {
        if (target.enabled === false) continue;
        // Without routeEvent every target gets every event (single-gateway mode).
        if (options.routeEvent && gatewayOfTarget(target) !== eventGateway) continue;
        const message = messageFor(gatewayOfTarget(target));
        if (!message) continue;
        if (target.events?.length && !target.events.includes(message.name)) continue;
        const body = message.body;
        const notes: DeliveryNote[] = [];
        let dueAt = now;
        const delay = faults.delayMs + (chaos.delayMs ?? 0);
        if (delay > 0) {
          dueAt += delay;
          notes.push('delayed');
        }
        if (roll(faults.outOfOrderRate)) {
          dueAt += OUT_OF_ORDER_HOLD_MS;
          notes.push('out-of-order');
        }
        const signed = !roll(faults.unsignedRate);
        if (!signed) notes.push('unsigned');
        created.push(create(target, event.id, message.name, body, { signed, dueAt, notes }));
        if (chaos.duplicate || roll(faults.duplicateRate)) created.push(create(target, event.id, message.name, body, { signed, dueAt, notes: [...notes, 'duplicate'] }));
      }
      return created;
    },

    /** Sends every delivery that is due, oldest first, one at a time. Returns how many. */
    tick(): Promise<number> {
      if (running) return running;
      running = (async () => {
        let sent = 0;
        // Loop: deliveries enqueued while this pass was sending are picked up too.
        for (;;) {
          const now = options.clock.now();
          const due = [...deliveries.values()]
            .filter((d) => isOpen(d) && d.nextAttemptAt !== null && d.nextAttemptAt <= now)
            .sort((a, b) => (a.nextAttemptAt ?? 0) - (b.nextAttemptAt ?? 0));
          if (due.length === 0) return sent;
          for (const delivery of due) await attempt(delivery);
          sent += due.length;
        }
      })().finally(() => {
        running = null;
      });
      return running;
    },

    /** Sends a past delivery again now, with the same body and event id. */
    replay(id: string, overrides: { signed?: boolean } = {}): Delivery {
      const original = deliveries.get(id);
      if (!original) throw new Error(`delivery ${id} not found`);
      const target = findTarget(original.targetId) ?? { id: original.targetId, url: original.url, secret: '', ...(original.gateway && { gateway: original.gateway }) };
      const signed = overrides.signed ?? original.signed;
      return create(target, original.eventId, original.event, original.body, { signed, dueAt: options.clock.now(), notes: signed ? ['replay'] : ['replay', 'unsigned'] });
    },

    /** Replays a delivery twice, to test idempotency on the receiving side. */
    sendTwice(id: string): Delivery[] {
      return [dispatcher.replay(id), dispatcher.replay(id)].map((d) => {
        if (!d.notes.includes('duplicate')) d.notes.push('duplicate');
        return d;
      });
    },

    /** Every delivery, oldest first, for persisting. */
    snapshot: (): Delivery[] => [...deliveries.values()].map((d) => structuredClone(d)),
    /** Loads persisted deliveries; open ones are retried on the next tick. */
    restore(saved: readonly Delivery[]): void {
      for (const delivery of saved) deliveries.set(delivery.id, structuredClone(delivery));
      trim();
    },

    get: (id: string): Delivery | undefined => deliveries.get(id),
    /** Newest first. */
    list: (): Delivery[] => [...deliveries.values()].reverse(),
    faults: (): FaultConfig => ({ ...faults }),
    setFaults(partial: Partial<FaultConfig>): FaultConfig {
      for (const [key, value] of Object.entries(partial)) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (key !== 'delayMs' && value > 1)) {
          throw new RangeError(`invalid fault setting ${key}=${String(value)}`);
        }
      }
      faults = { ...faults, ...partial };
      return dispatcher.faults();
    },
    subscribe(listener: DeliveryListener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clear(): void {
      deliveries.clear();
      adhoc.clear();
    },
  };
  return dispatcher;
}

export type Dispatcher = ReturnType<typeof createDispatcher>;
