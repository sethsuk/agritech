/**
 * fetch() for our own API routes. Throws ApiError carrying the response body, whose
 * `error` is a code (see lib/i18n/labels.ts errorMessage) — never display text.
 * A network failure becomes `{ error: "network" }` so the UI can say "no connection"
 * instead of a generic failure (common on a farm with patchy signal). So does a request
 * that takes longer than API_TIMEOUT_MS: on weak signal a request can otherwise hang with
 * the button stuck on "Submitting…". Retrying is safe — submit-log is idempotent (the
 * token's submission id), so a retry after a request that did arrive returns the original.
 */
export const API_TIMEOUT_MS = 20_000;

/** An abort signal that fires after `ms` (works on older phone browsers too). */
export function timeoutSignal(ms: number): AbortSignal {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}
export class ApiError extends Error {
  constructor(public status: number, public body: { error: string; [k: string]: unknown }) {
    super(body.error);
  }
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      signal: rest.signal ?? timeoutSignal(API_TIMEOUT_MS),
      headers: json !== undefined ? { "Content-Type": "application/json", ...rest.headers } : rest.headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, { error: "network" });
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, body && typeof body.error === "string" ? body : { error: "server_error" });
  }
  return body as T;
}

/** The error body of anything thrown by api() (or a generic one). */
export function errorBody(err: unknown): { error: string; [k: string]: unknown } {
  return err instanceof ApiError ? err.body : { error: "server_error" };
}
