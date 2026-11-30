// A tiny HTTP client for drivers: JSON and form bodies, no redirects followed.

export interface HttpResponse {
  status: number;
  headers: Headers;
  text: string;
  json<T>(): T;
}

export async function request(url: string, init: { method?: string; headers?: Record<string, string>; json?: unknown; form?: Record<string, string>; body?: string } = {}): Promise<HttpResponse> {
  const headers: Record<string, string> = { ...init.headers };
  let body: string | undefined = init.body;
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  } else if (init.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(init.form).toString();
  }
  const response = await fetch(url, { method: init.method ?? (body ? 'POST' : 'GET'), headers, redirect: 'manual', ...(body !== undefined && { body }) });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    text,
    json<T>() {
      return JSON.parse(text) as T;
    },
  };
}

/** Throws with the body when a call does not succeed, so suite failures say why. */
export function expectOk(response: HttpResponse, what: string): HttpResponse {
  if (response.status >= 400) throw new Error(`${what} failed with HTTP ${response.status}: ${response.text.slice(0, 300)}`);
  return response;
}

/** Hidden inputs of an auto-post page (PayU and Paytm returns). */
export const hiddenFields = (html: string): Record<string, string> =>
  Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')]));
