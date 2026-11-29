import { createEngine, createRandom } from '@sandpay/core';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { applyStatusChaos, installApiFaults } from './fastify.ts';

const app = async (faults: { rateLimitRate: number; serverErrorRate: number; delayMs: number; resetRate?: number }) => {
  const server = Fastify();
  installApiFaults(server, { faults: () => faults, random: createRandom('kit'), sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ code: kind }) });
  server.get('/ok', () => ({ ok: true }));
  return server;
};

describe('API fault hook', () => {
  it('passes requests through without faults', async () => {
    expect((await (await app({ rateLimitRate: 0, serverErrorRate: 0, delayMs: 0 })).inject('/ok')).json()).toEqual({ ok: true });
  });

  it("uses the gateway's own envelope for 429 and 500", async () => {
    expect((await (await app({ rateLimitRate: 1, serverErrorRate: 0, delayMs: 0 })).inject('/ok')).json()).toEqual({ code: 'rate_limit' });
    expect((await (await app({ rateLimitRate: 0, serverErrorRate: 1, delayMs: 0 })).inject('/ok')).statusCode).toBe(500);
  });

  it('drops the connection for resets', async () => {
    await expect((await app({ rateLimitRate: 0, serverErrorRate: 0, delayMs: 0, resetRate: 1 })).inject('/ok')).rejects.toThrow();
  });
});

describe('status chaos', () => {
  const setup = async (chaos: string) => {
    const engine = createEngine();
    const order = engine.createOrder({ amount: 100, meta: { chaos } });
    const server = Fastify();
    server.get('/status', (_request, reply) => {
      if (applyStatusChaos(order, reply, { sendTimeout: (r) => void r.code(504).send({ code: 'TIMEOUT' }), timeoutMs: 20 })) return reply;
      return { state: 'COMPLETED' };
    });
    return server;
  };

  it('answers 504 after the hold for status_timeout', async () => {
    const res = await (await setup('status_timeout')).inject('/status');
    expect(res.statusCode).toBe(504);
  });

  it('drops the connection for status_reset', async () => {
    await expect((await setup('status_reset')).inject('/status')).rejects.toThrow();
  });

  it('leaves other orders alone', async () => {
    expect((await (await setup('pending')).inject('/status')).json()).toEqual({ state: 'COMPLETED' });
  });
});
