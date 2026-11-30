// Keeps docs/openapi/sandpay-admin.openapi.json in step with the admin routes.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('control API OpenAPI spec', () => {
  it('documents every admin route and nothing else', () => {
    const spec = JSON.parse(read('../../../../docs/openapi/sandpay-admin.openapi.json')) as { openapi: string; paths: Record<string, Record<string, unknown>> };
    expect(spec.openapi).toBe('3.1.0');
    const routes = [read('./routes.ts'), read('./scenarios.ts')]
      .flatMap((source) => [...source.matchAll(/app\.(get|post|put|delete|patch)(?:<[^>]*>)?\('([^']+)'/g)])
      .map(([, method = '', path = '']) => `${method} ${path.replace(/:(\w+)/g, '{$1}')}`)
      .sort();
    const documented = Object.entries(spec.paths)
      .flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method} ${path}`))
      .sort();
    expect(documented).toEqual(routes);
  });
});
