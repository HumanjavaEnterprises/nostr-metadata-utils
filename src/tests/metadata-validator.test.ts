import { describe, it, expect, vi } from 'vitest';
import { MetadataValidator } from '../core/metadata-validator.js';
import { normalizePubkey } from '../core/nip05.js';

const VALID_PUBKEY = 'a'.repeat(64);
const OTHER_PUBKEY = 'b'.repeat(64);
const NPUB_PUBKEY = 'npub1sn0wdenkukak0d9dfczzeacvhkrgz92ak56egt7vdgzn8pv2wfqqhrjdv9';

/** Inject a fetch that serves a fixed .well-known/nostr.json payload. */
function mockWellKnown(names: Record<string, string> | undefined, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(names === undefined ? {} : { names }), { status })) as unknown as typeof fetch;
}

describe('MetadataValidator', () => {
  it('should create instance with default options', () => {
    const validator = new MetadataValidator();
    expect(validator).toBeDefined();
  });

  it('returns isValid=true with DEFAULT options for a genuine well-known name->pubkey mapping', async () => {
    const fetch = mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator({ fetch });
    const result = await validator.verify('alice@example.com', VALID_PUBKEY);
    expect(result.isValid).toBe(true);
    expect(result.pubkey).toBe(VALID_PUBKEY);
    expect(result.identifier).toBe('alice@example.com');
  });

  it('normalizes uppercase hex pubkeys to lowercase and verifies', async () => {
    const fetch = mockWellKnown({ alice: VALID_PUBKEY.toUpperCase() });
    const validator = new MetadataValidator({ fetch });
    const result = await validator.verify('alice@example.com', VALID_PUBKEY);
    expect(result.isValid).toBe(true);
    expect(result.pubkey).toBe(VALID_PUBKEY);
  });

  it('does not verify when the well-known mapping is for a different name', async () => {
    const fetch = mockWellKnown({ bob: OTHER_PUBKEY });
    const validator = new MetadataValidator({ fetch });
    const result = await validator.verify('alice@example.com', VALID_PUBKEY);
    expect(result.isValid).toBe(false);
    expect(result.pubkey).toBeUndefined();
  });

  it('rejects an npub-form pubkey instead of reporting it verified', async () => {
    const fetch = mockWellKnown({ alice: NPUB_PUBKEY });
    const validator = new MetadataValidator({ fetch });
    const result = await validator.verify('alice@example.com', VALID_PUBKEY);
    expect(result.isValid).toBe(false);
    expect(result.pubkey).toBeUndefined();
  });

  it('rejects malformed / wrong-length hex pubkeys', async () => {
    for (const bad of ['not-a-key', 'abc123', 'z'.repeat(64), VALID_PUBKEY + 'aa', '']) {
      const fetch = mockWellKnown({ alice: bad });
      const validator = new MetadataValidator({ fetch });
      const result = await validator.verify('alice@example.com', VALID_PUBKEY);
      expect(result.isValid).toBe(false);
      expect(result.pubkey).toBeUndefined();
    }
  });

  it('rejects invalid identifier formats', async () => {
    const fetch = mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator({ fetch });
    const result = await validator.verify('no-at-sign', VALID_PUBKEY);
    expect(result.isValid).toBe(false);
  });

  it('should handle batch verification', async () => {
    const fetch = mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator({ fetch });
    const identifiers = ['alice@example.com', 'bob@example.com'];
    const results = await validator.verifyBatch(identifiers.map(identifier => ({ identifier, pubkey: VALID_PUBKEY })));
    expect(results).toHaveLength(2);
    expect(results[0].identifier).toBe(identifiers[0]);
    expect(results[0].isValid).toBe(true);
    expect(results[1].identifier).toBe(identifiers[1]);
    expect(results[1].isValid).toBe(false);
  });

  it('generates a "Verified" badge for a valid identifier', async () => {
    const fetch = mockWellKnown({ alice: VALID_PUBKEY });
    const validator = new MetadataValidator({ fetch });
    const badge = await validator.generateBadge('alice@example.com', VALID_PUBKEY, {
      colors: { background: '#1a1a1a', text: '#ffffff' }
    });
    expect(badge).toContain('svg');
    expect(badge).toContain('✓ Verified');
  });

  it('generates an "Unverified" badge for an invalid identifier', async () => {
    const fetch = mockWellKnown({});
    const validator = new MetadataValidator({ fetch });
    const badge = await validator.generateBadge('alice@example.com', VALID_PUBKEY);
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
