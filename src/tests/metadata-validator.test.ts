import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MetadataValidator } from '../core/metadata-validator.js';
import { DNSValidator, normalizePubkey } from '../validators/dns-validator.js';

const VALID_PUBKEY = 'a'.repeat(64);
const OTHER_PUBKEY = 'b'.repeat(64);
const NPUB_PUBKEY = 'npub1sn0wdenkukak0d9dfczzeacvhkrgz92ak56egt7vdgzn8pv2wfqqhrjdv9';

/** Mock globalThis.fetch to serve a fixed .well-known/nostr.json payload. */
function mockWellKnown(names: Record<string, string> | undefined, ok = true, status = 200): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    json: async () => (names === undefined ? {} : { names })
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Mock globalThis.fetch to fail (network error), forcing the DNS TXT fallback. */
function mockFetchFailure(): void {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unreachable')));
}

/** Stub the private DNS TXT query so tests never hit live DNS servers. */
function stubTxtRecords(records: Array<{ type: string; name: string; value: string; ttl: number }>): void {
  vi.spyOn(DNSValidator.prototype as unknown as { queryDNSTxtRecords: () => Promise<unknown> }, 'queryDNSTxtRecords')
    .mockResolvedValue(records);
}

beforeEach(() => {
  // Default: no TXT records unless a test provides them. Keeps every test
  // deterministic and off the network.
  stubTxtRecords([]);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MetadataValidator', () => {
  it('should create instance with default options', () => {
    const validator = new MetadataValidator();
    expect(validator).toBeDefined();
  });

  it('returns isValid=true with DEFAULT options for a genuine well-known name->pubkey mapping', async () => {
    mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator();
    const result = await validator.verify('alice@example.com');
    expect(result.isValid).toBe(true);
    expect(result.dnsValid).toBe(true);
    expect(result.pubkey).toBe(VALID_PUBKEY);
    expect(result.identifier).toBe('alice@example.com');
  });

  it('normalizes uppercase hex pubkeys to lowercase and verifies', async () => {
    mockWellKnown({ alice: VALID_PUBKEY.toUpperCase() });
    const validator = new MetadataValidator();
    const result = await validator.verify('alice@example.com');
    expect(result.isValid).toBe(true);
    expect(result.pubkey).toBe(VALID_PUBKEY);
  });

  it('does not verify when the well-known mapping is for a different name', async () => {
    mockWellKnown({ bob: OTHER_PUBKEY });
    const validator = new MetadataValidator();
    const result = await validator.verify('alice@example.com');
    expect(result.isValid).toBe(false);
    expect(result.pubkey).toBeUndefined();
  });

  it('rejects an npub-form pubkey instead of reporting it verified', async () => {
    mockWellKnown({ alice: NPUB_PUBKEY });
    const validator = new MetadataValidator();
    const result = await validator.verify('alice@example.com');
    expect(result.isValid).toBe(false);
    expect(result.pubkey).toBeUndefined();
  });

  it('rejects malformed / wrong-length hex pubkeys', async () => {
    for (const bad of ['not-a-key', 'abc123', 'z'.repeat(64), VALID_PUBKEY + 'aa', '']) {
      mockWellKnown({ alice: bad });
      const validator = new MetadataValidator();
      const result = await validator.verify('alice@example.com');
      expect(result.isValid).toBe(false);
      expect(result.pubkey).toBeUndefined();
    }
  });

  it('rejects invalid identifier formats', async () => {
    mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator();
    const result = await validator.verify('no-at-sign');
    expect(result.isValid).toBe(false);
  });

  it('falls back to DNS TXT records when the well-known fetch fails', async () => {
    mockFetchFailure();
    stubTxtRecords([{ type: 'TXT', name: 'example.com', value: `nostr=alice:${VALID_PUBKEY}`, ttl: 300 }]);
    const validator = new MetadataValidator();
    const result = await validator.verify('alice@example.com');
    expect(result.isValid).toBe(true);
    expect(result.pubkey).toBe(VALID_PUBKEY);
  });

  it('rejects npub/garbage pubkeys from the DNS TXT fallback path too', async () => {
    mockFetchFailure();
    stubTxtRecords([{ type: 'TXT', name: 'example.com', value: `nostr=alice:${NPUB_PUBKEY}`, ttl: 300 }]);
    const validator = new MetadataValidator();
    const result = await validator.verify('alice@example.com');
    expect(result.isValid).toBe(false);
    expect(result.pubkey).toBeUndefined();
  });

  it('should handle batch verification', async () => {
    mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator();
    const identifiers = ['alice@example.com', 'bob@example.com'];
    const results = await validator.verifyBatch(identifiers);
    expect(results).toHaveLength(2);
    expect(results[0].identifier).toBe(identifiers[0]);
    expect(results[0].isValid).toBe(true);
    expect(results[1].identifier).toBe(identifiers[1]);
    expect(results[1].isValid).toBe(false);
  });

  it('generates a "Verified" badge for a valid identifier', async () => {
    mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator();
    const badge = await validator.generateBadge('alice@example.com', {
      style: 'modern',
      colors: { background: '#1a1a1a', text: '#ffffff' }
    });
    expect(badge).toContain('svg');
    expect(badge).toContain('✓ Verified');
  });

  it('generates an "Unverified" badge for an invalid identifier', async () => {
    mockWellKnown({});
    const validator = new MetadataValidator();
    const badge = await validator.generateBadge('alice@example.com');
    expect(badge).toContain('✗ Unverified');
  });
});

describe('normalizePubkey', () => {
  it('accepts 64-char lowercase hex', () => {
    expect(normalizePubkey(VALID_PUBKEY)).toBe(VALID_PUBKEY);
  });

  it('normalizes case and whitespace', () => {
    expect(normalizePubkey(`  ${VALID_PUBKEY.toUpperCase()}  `)).toBe(VALID_PUBKEY);
  });

  it('rejects npub, wrong length, non-hex, and non-strings', () => {
    expect(normalizePubkey(NPUB_PUBKEY)).toBeUndefined();
    expect(normalizePubkey(VALID_PUBKEY.slice(0, 63))).toBeUndefined();
    expect(normalizePubkey('g'.repeat(64))).toBeUndefined();
    expect(normalizePubkey(undefined)).toBeUndefined();
    expect(normalizePubkey('')).toBeUndefined();
  });
});
