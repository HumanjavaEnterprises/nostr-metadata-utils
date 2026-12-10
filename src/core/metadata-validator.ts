import { VerificationOptions, VerificationResult, BadgeOptions, BatchEntry } from '../types/index.js';
import {
  FetchLike,
  Nip05Resolution,
  normalizePubkey,
  parseNip05Identifier,
  resolveNip05,
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_TIMEOUT_MS
} from './nip05.js';
import { Cache } from '../utils/cache.js';
import { positiveOr } from '../utils/options.js';

/** Options that existed in <=0.2.x but never did anything (or disabled the only check). */
const REMOVED_OPTIONS = ['checkDNS', 'checkRelays', 'validateSignature', 'retryAttempts'] as const;

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function badgeColor(value: string | undefined, fallback: string, field: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
    throw new TypeError(`BadgeOptions.colors.${field} must be a hex color like #1a1a1a`);
  }
  return value;
}

/** Cache lifetime in seconds: 0 turns caching off; anything that is not a finite number >= 0 means the default. */
function cacheSeconds(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 3600;
}

export class MetadataValidator {
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly batchConcurrency: number;
  private readonly fetchImpl?: FetchLike;
  private readonly cache: Cache<Nip05Resolution>;

  constructor(options: VerificationOptions = {}) {
    for (const key of REMOVED_OPTIONS) {
      if ((options as Record<string, unknown>)[key] !== undefined) {
        throw new TypeError(
          `MetadataValidator option "${key}" was removed in 0.4.0 (it was never implemented). ` +
            'verify() always performs the NIP-05 well-known check and compares the pubkey.'
        );
      }
    }
    this.timeoutMs = positiveOr(options.verificationTimeout, DEFAULT_TIMEOUT_MS);
    this.maxResponseBytes = positiveOr(options.maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES);
    this.batchConcurrency = Math.max(1, Math.floor(positiveOr(options.batchConcurrency, 5)));
    this.fetchImpl = options.fetch;
    this.cache = new Cache<Nip05Resolution>(cacheSeconds(options.cacheTimeout), positiveOr(options.maxCacheEntries, 1000));
  }

  /**
   * Verify that `identifier` (a NIP-05 `name@domain`) belongs to `pubkey`.
   *
   * `isValid` is true only when the domain's `.well-known/nostr.json` lists
   * the name for exactly this pubkey. Fails closed on any error, a malformed
   * identifier, or a missing / malformed pubkey. Never throws.
   */
  async verify(identifier: string, pubkey: string): Promise<VerificationResult> {
    const result: VerificationResult = { identifier, isValid: false, timestamp: Date.now() };

    const expected = normalizePubkey(pubkey);
    if (!expected) {
      result.error = 'A 64-char hex pubkey claiming the identifier is required';
      return result;
    }
    const parsed = parseNip05Identifier(identifier);
    if (!parsed) {
      result.error = 'Invalid NIP-05 identifier (expected <a-z0-9-_.>@<hostname>)';
      return result;
    }
    const key = `${parsed.name}@${parsed.domain}`;

    try {
      // The cache stores what the domain lists, never a verdict, so a cached
      // entry for one key can never verify a different claimed key.
      let resolution = this.cache.get(key);
      if (!resolution) {
        resolution = await resolveNip05(key, {
          fetch: this.fetchImpl,
          timeoutMs: this.timeoutMs,
          maxResponseBytes: this.maxResponseBytes
        });
        this.cache.set(key, resolution);
      }
      if (resolution.pubkey !== expected) {
        result.error = `${parsed.domain} lists "${parsed.name}" for a different pubkey; the claimed pubkey does not match`;
        return result;
      }
      result.isValid = true;
      result.pubkey = resolution.pubkey;
      result.relays = [...resolution.relays];
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'Unknown error occurred';
    }
    return result;
  }

  /** Verify many identifier/pubkey claims, at most `batchConcurrency` at a time. Results keep input order. */
  async verifyBatch(entries: BatchEntry[]): Promise<VerificationResult[]> {
    const results = new Array<VerificationResult>(entries.length);
    let next = 0;
    const worker = async () => {
      while (next < entries.length) {
        const i = next++;
        const entry = entries[i] as Partial<BatchEntry> | null | undefined;
        results[i] = await this.verify(
          typeof entry?.identifier === 'string' ? entry.identifier : '',
          typeof entry?.pubkey === 'string' ? entry.pubkey : ''
        );
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.batchConcurrency, entries.length) }, worker));
    return results;
  }

  /**
   * Render a small SVG badge: "✓ Verified" only when verify(identifier, pubkey)
   * passes. Colors must be hex (`#rgb[a]` / `#rrggbb[aa]`); anything else throws
   * a TypeError, so option values can never inject markup.
   */
  async generateBadge(identifier: string, pubkey: string, options: BadgeOptions = {}): Promise<string> {
    const background = badgeColor(options.colors?.background, '#1a1a1a', 'background');
    const text = badgeColor(options.colors?.text, '#ffffff', 'text');
    const border = badgeColor(options.colors?.border, background, 'border');
    const result = await this.verify(identifier, pubkey);

    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="200" height="50">
        <rect width="200" height="50" rx="10" fill="${background}" stroke="${border}"/>
        <text x="100" y="30" text-anchor="middle" fill="${text}">
          ${result.isValid ? '✓ Verified' : '✗ Unverified'}
        </text>
      </svg>
    `.trim();
  }

  /**
   * Re-run verify(identifier, pubkey) every `intervalMs` (default 60000) and
   * pass each result to `callback`. Returns a function that stops the watch.
   * Results are served from the cache until `cacheTimeout` expires. An error
   * thrown by `callback` is swallowed so it cannot become an unhandled
   * rejection; the timer is unref'd where supported (Node) so it does not keep
   * the process alive.
   */
  watchStatus(
    identifier: string,
    pubkey: string,
    callback: (result: VerificationResult) => void,
    intervalMs: number = 60_000
  ): () => void {
    const interval = setInterval(async () => {
      try {
        callback(await this.verify(identifier, pubkey));
      } catch {
        // a throwing callback must not crash the host
      }
    }, positiveOr(intervalMs, 60_000));
    (interval as { unref?: () => void }).unref?.();

    return () => clearInterval(interval);
  }
}
