// Multi-gateway mode: events go only to targets of their own gateway, signed with that
// gateway's scheme; per-order callback URLs and chaos overrides apply per event.
import { createEngine, createManualClock, createRandom, eventGateway, type AnyEvent, type WebhookFormat } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { createDispatcher, type EventFaults, type WebhookTarget } from './dispatcher.ts';
import type { SendRequest, SendResult } from './sender.ts';

const formatNamed = (prefix: string): WebhookFormat => ({
  events: [`${prefix}.order`],
  format: (event) => (event.type === 'order.created' ? { name: `${prefix}.order`, payload: { gateway: prefix, id: event.data.order.id } } : null),
  headers: (body, secret) => ({ [`x-${prefix}-signature`]: `${secret}:${body.length}` }),
});

const setup = (options: { eventTargets?: (event: AnyEvent) => WebhookTarget[]; eventFaults?: (event: AnyEvent) => EventFaults } = {}) => {
  const clock = createManualClock(1_000_000);
  const engine = createEngine({ seed: 'gateways', clock });
  const sent: SendRequest[] = [];
  const send = (request: SendRequest): Promise<SendResult> => {
    sent.push(request);
    return Promise.resolve({ statusCode: 200, responseBody: 'ok', latencyMs: 1 });
  };
  const targets: WebhookTarget[] = [
    { id: 'rzp', url: 'http://localhost:3000/razorpay', secret: 'r' },
    { id: 'pp', url: 'http://localhost:3000/phonepe', secret: 'p', gateway: 'phonepe' },
  ];
  const razorpay = formatNamed('razorpay');
  const dispatcher = createDispatcher({
    format: razorpay,
    formats: { razorpay, phonepe: formatNamed('phonepe'), cashfree: formatNamed('cashfree') },
    routeEvent: eventGateway,
    targets: () => targets,
    clock,
    random: createRandom('gw'),
    newId: (prefix) => engine.newId(prefix),
    send,
    ...options,
  });
  const order = (gateway?: 'phonepe' | 'cashfree'): AnyEvent => {
    engine.createOrder({ amount: 100, ...(gateway && { gateway }) });
    return engine.events.at(-1) as AnyEvent;
  };
  return { dispatcher, sent, order };
};

describe('dispatcher in multi-gateway mode', () => {
  it('sends each event only to targets of its own gateway', async () => {
    const { dispatcher, sent, order } = setup();
    expect(dispatcher.enqueue(order()).map((d) => d.targetId)).toEqual(['rzp']);
    expect(dispatcher.enqueue(order('phonepe')).map((d) => d.targetId)).toEqual(['pp']);
    expect(dispatcher.enqueue(order('cashfree'))).toEqual([]);
    await dispatcher.tick();
    expect(sent.map((r) => r.url)).toEqual(['http://localhost:3000/razorpay', 'http://localhost:3000/phonepe']);
  });

  it("signs with the target gateway's scheme and records the gateway", async () => {
    const { dispatcher, sent, order } = setup();
    const [delivery] = dispatcher.enqueue(order('phonepe'));
    await dispatcher.tick();
    expect(delivery?.gateway).toBe('phonepe');
    expect(JSON.parse(sent[0]?.body ?? '{}')).toMatchObject({ gateway: 'phonepe' });
    expect(Object.keys(sent[0]?.headers ?? {})).toEqual(['x-phonepe-signature']);
  });

  it('adds per-order callback targets and keeps them for retries and replays', async () => {
    const { dispatcher, sent, order } = setup({
      eventTargets: (event) => (eventGateway(event) === 'cashfree' ? [{ id: 'notify_1', url: 'http://localhost:4000/notify', secret: 'c', gateway: 'cashfree' }] : []),
    });
    const [delivery] = dispatcher.enqueue(order('cashfree'));
    await dispatcher.tick();
    dispatcher.replay(delivery?.id ?? '');
    await dispatcher.tick();
    expect(sent.map((r) => r.url)).toEqual(['http://localhost:4000/notify', 'http://localhost:4000/notify']);
    expect(sent[1]?.headers).toHaveProperty('x-cashfree-signature');
  });

  it('drops or duplicates webhooks when a chaos preset asks for it', () => {
    let chaos: EventFaults = { drop: true };
    const { dispatcher, order } = setup({ eventFaults: () => chaos });
    expect(dispatcher.enqueue(order())).toEqual([]);
    chaos = { duplicate: true };
    const deliveries = dispatcher.enqueue(order());
    expect(deliveries).toHaveLength(2);
    expect(deliveries[1]?.notes).toContain('duplicate');
    chaos = { delayMs: 15_000 };
    const [late] = dispatcher.enqueue(order());
    expect(late?.notes).toContain('delayed');
    expect(late?.nextAttemptAt).toBe(1_000_000 + 15_000);
  });
});
