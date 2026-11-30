import { readFileSync } from 'node:fs';
import { GATEWAY_LABELS, GATEWAYS } from '../packages/core/src/gateways/index.ts';
import { describe, expect, it } from 'vitest';
import { COLLECTION_PATH, render } from './postman.ts';

describe('Postman collection', () => {
  it('is up to date (run scripts/postman.ts after changing it)', () => {
    expect(readFileSync(COLLECTION_PATH, 'utf8')).toBe(render());
  });

  it('has a folder for every gateway', () => {
    const names = (JSON.parse(render()) as { item: { name: string }[] }).item.map((f) => f.name);
    for (const gateway of GATEWAYS) expect(names.some((n) => n.startsWith(GATEWAY_LABELS[gateway].split(' ')[0] ?? ''))).toBe(true);
  });
});
