/**
 * NIP-05 identifier parsing and `.well-known/nostr.json` resolution.
 *
 * Uses only standard Web APIs (fetch, AbortController, ReadableStream,
 * TextDecoder), so it runs on Node >= 22.12, Cloudflare Workers and browsers.
 * `fetch` is injectable for tests and custom transports.
 */

import { positiveOr } from '../utils/options.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface Nip05ResolveOptions {
  /** fetch implementation (default: globalThis.fetch). */
  fetch?: FetchLike;
  /** Whole-request timeout in ms, including reading the body (default 5000). */
  timeoutMs?: number;
  /** Maximum accepted response body size in bytes (default 65536). */
  maxResponseBytes?: number;
}

export interface Nip05Identifier {
  /** Lowercased local part (`_` for the root identifier). */
  name: string;
  /** Lowercased bare hostname. */
  domain: string;
}

export interface Nip05Resolution {
  /** 32-byte lowercase hex pubkey the domain lists for the name. */
  pubkey: string;
  /** ws:// or wss:// relay URLs the domain lists for that pubkey (may be empty). */
  relays: string[];
}

export const DEFAULT_TIMEOUT_MS = 5000;
export const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024;

/** NIP-05: local-part is restricted to a-z0-9-_. and is case-insensitive. */
const LOCAL_PART = /^[a-z0-9._-]+$/;
/** One DNS label: 1-63 chars of a-z0-9 and inner hyphens. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * NIP-05/NIP-01 require pubkeys to be 32-byte lowercase hex (64 chars).
 * Returns the normalized (trimmed, lowercased) pubkey if it conforms,
 * otherwise undefined. Rejects npub-form, wrong-length, and non-hex values.
 */
export function normalizePubkey(value?: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(normalized) ? normalized : undefined;
}

/**
 * Strictly parse a NIP-05 identifier `<local-part>@<domain>`.
 *
 * - local-part: NIP-05 charset `a-z0-9-_.` (input is lowercased first).
 * - domain: a bare DNS hostname with at least two labels and a non-numeric
 *   TLD. No path, query, fragment, port, userinfo, IP literal, trailing dot,
 *   whitespace or `localhost`.
 *
 * Returns null for anything else.
 */
export function parseNip05Identifier(identifier: unknown): Nip05Identifier | null {
  if (typeof identifier !== 'string' || identifier.length > 320) {
    return null;
  }
  // ASCII only, checked before lowercasing: toLowerCase() folds some non-ASCII
  // characters to ASCII (e.g. KELVIN SIGN U+212A -> "k").
  if (!/^[\x21-\x7e]+$/.test(identifier)) {
    return null;
  }
  const at = identifier.indexOf('@');
  if (at <= 0 || at !== identifier.lastIndexOf('@')) {
    return null;
  }
  const name = identifier.slice(0, at).toLowerCase();
  const domain = identifier.slice(at + 1).toLowerCase();
  if (!LOCAL_PART.test(name)) {
    return null;
  }
  if (domain.length === 0 || domain.length > 253) {
    return null;
  }
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every(l => LABEL.test(l))) {
    return null;
  }
  // A TLD is never numeric. The WHATWG URL parser treats a host whose last
  // label is decimal or 0x-hex as IPv4 (e.g. 0x7f.0x1, 127.0.0.0x1), so
  // reject both forms.
  if (/^(0x[0-9a-f]*|[0-9]+)$/.test(labels[labels.length - 1])) {
    return null;
  }
  if (labels[labels.length - 1] === 'localhost') {
    return null;
  }
  return { name, domain };
}

class Nip05Timeout extends Error {
  constructor(ms: number) {
    super(`NIP-05 request timed out after ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

async function readCapped(response: Response, maxBytes: number, signal?: AbortSignal): Promise<string> {
  const declared = response.headers?.get?.('content-length');
  if (declared !== null && declared !== undefined && Number(declared) > maxBytes) {
    throw new Error(`NIP-05 response too large (${declared} > ${maxBytes} bytes)`);
  }
  const body = response.body;
  if (!body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new Error(`NIP-05 response too large (> ${maxBytes} bytes)`);
    }
    return text;
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (signal?.aborted) {
      // A custom fetch may ignore the abort signal: stop reading once the timeout has fired.
      await reader.cancel().catch(() => undefined);
      throw new Error('NIP-05 request aborted');
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`NIP-05 response too large (> ${maxBytes} bytes)`);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function extractRelays(data: Record<string, unknown>, pubkey: string): string[] {
  const relays = data.relays;
  if (!relays || typeof relays !== 'object') return [];
  const list = (relays as Record<string, unknown>)[pubkey];
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const r of list) {
    if (typeof r !== 'string') continue;
    try {
      const u = new URL(r);
      if (u.protocol === 'wss:' || u.protocol === 'ws:') out.push(r);
    } catch {
      // not a URL
    }
  }
  return out;
}

/**
 * Resolve a NIP-05 identifier to the pubkey (and relays) its domain lists.
 *
 * Fetches `https://<domain>/.well-known/nostr.json?name=<local-part>` with
 * `redirect: 'manual'` and treats any 3xx / opaque-redirect response as a
 * failure (NIP-05: fetchers MUST ignore redirects; Workers reject
 * `redirect: 'error'`, so 'manual' is the portable form), a timeout and
 * a response size cap. Throws on any failure: malformed identifier, network
 * error, timeout, redirect, non-200 status, oversize or non-JSON body, name not
 * listed, or a listed value that is not 64-char hex.
 *
 * This only tells you what the domain says. To check a claim, compare the
 * returned pubkey with the claimant's pubkey (MetadataValidator.verify does).
 */
export async function resolveNip05(identifier: string, options: Nip05ResolveOptions = {}): Promise<Nip05Resolution> {
  const parsed = parseNip05Identifier(identifier);
  if (!parsed) {
    throw new TypeError('Invalid NIP-05 identifier (expected <a-z0-9-_.>@<hostname>)');
  }
  const fetchImpl: FetchLike | undefined = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('No fetch implementation available; pass options.fetch');
  }
  const timeoutMs = positiveOr(options.timeoutMs, DEFAULT_TIMEOUT_MS);
  const maxBytes = positiveOr(options.maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES);
  const url = `https://${parsed.domain}/.well-known/nostr.json?name=${encodeURIComponent(parsed.name)}`;
  // Defence in depth: the URL parser must see exactly the hostname we validated
  // (no IPv4 reinterpretation, no punycode or other normalisation).
  if (new URL(url).hostname !== parsed.domain) {
    throw new TypeError('Invalid NIP-05 identifier (domain is not a plain hostname)');
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Nip05Timeout(timeoutMs);
      controller.abort(err);
      reject(err);
    }, timeoutMs);
  });

  const work = (async (): Promise<Nip05Resolution> => {
    const response = await fetchImpl(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { accept: 'application/json' }
    });
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      throw new Error('NIP-05 well-known responded with a redirect; redirects are not followed');
    }
    if (response.status !== 200) {
      throw new Error(`NIP-05 well-known request failed with status ${response.status}`);
    }
    const text = await readCapped(response, maxBytes, controller.signal);
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('NIP-05 well-known response is not valid JSON');
    }
    if (!data || typeof data !== 'object') {
      throw new Error('NIP-05 well-known response is not a JSON object');
    }
    const names = (data as Record<string, unknown>).names;
    if (!names || typeof names !== 'object' || !Object.prototype.hasOwnProperty.call(names, parsed.name)) {
      throw new Error(`NIP-05: ${parsed.domain} does not list "${parsed.name}"`);
    }
    const pubkey = normalizePubkey((names as Record<string, unknown>)[parsed.name]);
    if (!pubkey) {
      throw new Error(`NIP-05: ${parsed.domain} lists "${parsed.name}" with a value that is not a 64-char hex pubkey`);
    }
    return { pubkey, relays: extractRelays(data as Record<string, unknown>, pubkey) };
  })();
  work.catch(() => undefined); // the race below may settle first; never leave this unhandled

  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
