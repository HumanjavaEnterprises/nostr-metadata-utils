/**
 * Regression tests for the 2026-11-10 review findings (M1-M5).
 * Each block reproduces the reviewer's attack and asserts it is now refused.
 * Every test runs off the network: fetch is injected.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as api from '../index.js';
import { MetadataValidator, parseNip05Identifier, resolveNip05, Cache } from '../index.js';

const ALICE = 'a'.repeat(64);
const MALLORY = 'c'.repeat(64);
const repoFile = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));

type FetchFn = typeof fetch;

function jsonFetch(body: unknown, init: ResponseInit = {}): ReturnType<typeof vi.fn> & FetchFn {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: 200, ...init })) as never;
}

describe('M1: verify() binds the identifier to the claimed pubkey', () => {
  it('a name the domain lists for a DIFFERENT key is not verified (and gets no Verified badge)', async () => {
    // Reviewer repro: kind-0 by mallory claims nip05 "jack@cash.app"; the domain lists jack -> someone else.
    const fetch = jsonFetch({ names: { jack: ALICE } });
    const v = new MetadataValidator({ fetch });
    const r = await v.verify('jack@cash.app', MALLORY);
    expect(r.isValid).toBe(false);
    expect(r.pubkey).toBeUndefined();
    expect(r.error).toMatch(/does not match/);
    const badge = await v.generateBadge('jack@cash.app', MALLORY);
    expect(badge).toContain('✗ Unverified');
    expect(badge).not.toContain('✓ Verified');
  });

  it('verifies only when the listed key equals the claimed key (case-insensitive hex input)', async () => {
    const fetch = jsonFetch({ names: { jack: ALICE } });
    const v = new MetadataValidator({ fetch });
    const r = await v.verify('jack@cash.app', ALICE.toUpperCase());
    expect(r.isValid).toBe(true);
    expect(r.pubkey).toBe(ALICE);
  });

  it('fails closed when no pubkey (or a malformed / npub pubkey) is supplied, without fetching', async () => {
    const fetch = jsonFetch({ names: { jack: ALICE } });
    const v = new MetadataValidator({ fetch });
    for (const bad of [undefined, '', 'npub1xyz', 'a'.repeat(63)]) {
      const r = await (v.verify as (i: string, p?: string) => Promise<api.VerificationResult>)('jack@cash.app', bad);
      expect(r.isValid).toBe(false);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a cached resolution for one key does not verify a different claimed key', async () => {
    const fetch = jsonFetch({ names: { jack: ALICE } });
    const v = new MetadataValidator({ fetch });
    expect((await v.verify('jack@cash.app', ALICE)).isValid).toBe(true);
    expect((await v.verify('jack@cash.app', MALLORY)).isValid).toBe(false);
  });

  it('the removed no-op options throw instead of silently disabling verification', () => {
    // Reviewer repro: new MetadataValidator({checkDNS:false}).verify('anyone@anything') was isValid:true.
    for (const opt of ['checkDNS', 'checkRelays', 'validateSignature', 'retryAttempts']) {
      expect(() => new MetadataValidator({ [opt]: false } as never)).toThrow(TypeError);
    }
  });
});

describe('M2: no DNS TXT fallback, no UDP resolver', () => {
  it('a failed well-known fetch is a failure (no fallback lookup)', async () => {
    const fetch = vi.fn(async () => {
      throw new Error('port 443 blocked');
    }) as unknown as FetchFn;
    const r = await new MetadataValidator({ fetch }).verify('bob@victim.example', MALLORY);
    expect(r.isValid).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('a well-known file that lacks the name is a failure (no fallback lookup)', async () => {
    const fetch = jsonFetch({ names: {} });
    const r = await new MetadataValidator({ fetch }).verify('bob@victim.example', MALLORY);
    expect(r.isValid).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('DNSValidator, dns-packet and dgram are gone', () => {
    expect((api as Record<string, unknown>).DNSValidator).toBeUndefined();
    expect(existsSync(repoFile('src/validators/dns-validator.ts'))).toBe(false);
    const pkg = JSON.parse(readFileSync(repoFile('package.json'), 'utf8'));
    expect(pkg.dependencies?.['dns-packet']).toBeUndefined();
  });
});

describe('M3: strict NIP-05 identifier + spec-conformant fetch', () => {
  it('path / query / fragment / port / userinfo injection in the domain is rejected before any fetch', async () => {
    const fetch = jsonFetch({ names: { bob: MALLORY } });
    const v = new MetadataValidator({ fetch });
    const attacks = [
      'bob@victim.example/uploads/evil.json?', // reviewer repro
      'bob@victim.example?x=1',
      'bob@victim.example#frag',
      'bob@victim.example:8443',
      'bob@user:pw@victim.example',
      'bob@evil.example\\victim.example',
      'bob@127.0.0.1',
      'bob@[::1]',
      'bob@localhost',
      'bob@api.localhost',
      'bob@victim.example.',
      'bob@-victim.example',
      'bob@victim',
      'bob@ victim.example',
      'b o b@victim.example',
      'bob+tag@victim.example',
      'bob%2f@victim.example',
      '@victim.example',
      'bob@0x7f.0x1', // checker: hex / short IPv4 forms the URL parser maps to IPs
      'bob@0xa9.0xfe.0xa9.0xfe',
      'bob@127.0.0.0x1',
      'bob@exampl\u212a.com', // KELVIN SIGN folds to "k" under toLowerCase
      'bob@ex\u00e4mple.com',
      'bob@',
      'bob'
    ];
    for (const id of attacks) {
      expect(parseNip05Identifier(id), id).toBeNull();
      const r = await v.verify(id, MALLORY);
      expect(r.isValid, id).toBe(false);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('lowercases the local part and domain (NIP-05 names are case-insensitive)', async () => {
    const fetch = jsonFetch({ names: { bob: ALICE } });
    expect(parseNip05Identifier('BOB@Victim.Example')).toEqual({ name: 'bob', domain: 'victim.example' });
    const r = await new MetadataValidator({ fetch }).verify('BOB@Victim.Example', ALICE);
    expect(r.isValid).toBe(true);
    expect(fetch.mock.calls[0][0]).toBe('https://victim.example/.well-known/nostr.json?name=bob');
  });

  it('accepts the NIP-05 local-part charset including _ root', () => {
    expect(parseNip05Identifier('_@example.com')).toEqual({ name: '_', domain: 'example.com' });
    expect(parseNip05Identifier('a.b-c_9@sub.example-x.co')).toEqual({ name: 'a.b-c_9', domain: 'sub.example-x.co' });
  });

  it('fetches with redirect:"manual" (portable to Workers) and an abort signal', async () => {
    const fetch = jsonFetch({ names: { bob: ALICE } });
    await resolveNip05('bob@example.com', { fetch });
    const init = fetch.mock.calls[0][1] as RequestInit;
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('treats a 3xx / opaque-redirect response as a failure (redirect: manual surfaces it; never followed)', async () => {
    const r302 = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/n.json' } }));
    await expect(resolveNip05('bob@example.com', { fetch: r302 as never })).rejects.toThrow(/redirect/i);
    const opaque = vi.fn(async () => ({ type: 'opaqueredirect', status: 0, ok: false, headers: new Headers() }));
    await expect(resolveNip05('bob@example.com', { fetch: opaque as never })).rejects.toThrow(/redirect/i);
  });

  it('times out a hanging server (signal honoured)', async () => {
    const hang = vi.fn((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason))));
    const t0 = Date.now();
    await expect(resolveNip05('bob@example.com', { fetch: hang as never, timeoutMs: 50 })).rejects.toThrow(/timed out|abort/i);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('times out even when an injected fetch ignores the signal', async () => {
    const deaf = vi.fn(() => new Promise(() => undefined));
    const r = await new MetadataValidator({ fetch: deaf as never, verificationTimeout: 50 }).verify('bob@example.com', ALICE);
    expect(r.isValid).toBe(false);
    expect(r.error).toMatch(/timed out/i);
  });

  it('caps the response size (declared Content-Length and streamed body)', async () => {
    const declared = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-length': '10000000' } }));
    await expect(resolveNip05('bob@example.com', { fetch: declared as never })).rejects.toThrow(/too large/i);

    const big = JSON.stringify({ names: { bob: ALICE }, pad: 'x'.repeat(200_000) });
    const streamed = vi.fn(async () => new Response(new Blob([big]).stream(), { status: 200 }));
    await expect(resolveNip05('bob@example.com', { fetch: streamed as never })).rejects.toThrow(/too large/i);

    const ok = jsonFetch({ names: { bob: ALICE }, pad: 'x'.repeat(1000) });
    await expect(resolveNip05('bob@example.com', { fetch: ok, maxResponseBytes: 2000 })).resolves.toMatchObject({ pubkey: ALICE });
  });

  it('returns the relays the well-known file lists for the pubkey (ws/wss URLs only)', async () => {
    const fetch = jsonFetch({
      names: { bob: ALICE },
      relays: { [ALICE]: ['wss://relay.example', 'https://not-a-relay.example', 42, 'ws://r2.example'] }
    });
    const res = await resolveNip05('bob@example.com', { fetch });
    expect(res).toEqual({ pubkey: ALICE, relays: ['wss://relay.example', 'ws://r2.example'] });
    const r = await new MetadataValidator({ fetch }).verify('bob@example.com', ALICE);
    expect(r.relays).toEqual(['wss://relay.example', 'ws://r2.example']);
  });

  it('does not log to the console', async () => {
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const fetch = vi.fn(async () => {
      throw new Error('boom');
    });
    await new MetadataValidator({ fetch: fetch as never }).verify('bob@example.com', ALICE);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });
});

describe('M4: badge options cannot inject SVG/HTML', () => {
  it('rejects a color that breaks out of the attribute (reviewer repro)', async () => {
    const fetch = jsonFetch({ names: { bob: ALICE } });
    const v = new MetadataValidator({ fetch });
    const payload = '"/><script>alert(1)</script><rect fill="';
    await expect(v.generateBadge('bob@example.com', ALICE, { colors: { background: payload } })).rejects.toThrow(TypeError);
    await expect(v.generateBadge('bob@example.com', ALICE, { colors: { text: payload } })).rejects.toThrow(TypeError);
    await expect(v.generateBadge('bob@example.com', ALICE, { colors: { border: 'red;x' } })).rejects.toThrow(TypeError);
  });

  it('accepts hex colors and emits only them', async () => {
    const fetch = jsonFetch({ names: { bob: ALICE } });
    const badge = await new MetadataValidator({ fetch }).generateBadge('bob@example.com', ALICE, {
      colors: { background: '#123', text: '#ABCDEF', border: '#11223344' }
    });
    expect(badge).toContain('fill="#123"');
    expect(badge).toContain('fill="#ABCDEF"');
    expect(badge).toContain('stroke="#11223344"');
    expect(badge).toContain('✓ Verified');
    expect(badge).not.toMatch(/<script/i);
  });
});

describe('M5: bounded cache and batch concurrency', () => {
  it('Cache evicts the oldest entry past maxEntries', () => {
    const c = new Cache<number>(3600, 2);
    c.set('a', 1);
    c.set('b', 2);
    c.set('c', 3);
    expect(c.get('a')).toBeNull();
    expect(c.get('b')).toBe(2);
    expect(c.get('c')).toBe(3);
    expect(c.size).toBe(2);
  });

  it('verifyBatch never runs more than batchConcurrency fetches at once', async () => {
    let inFlight = 0;
    let peak = 0;
    const fetch = vi.fn(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise(r => setTimeout(r, 5));
      inFlight--;
      return new Response(JSON.stringify({ names: { u: ALICE } }), { status: 200 });
    });
    const v = new MetadataValidator({ fetch: fetch as never, batchConcurrency: 3 });
    const entries = Array.from({ length: 12 }, (_, i) => ({ identifier: `u@d${i}.example`, pubkey: ALICE }));
    const results = await v.verifyBatch(entries);
    expect(results.map(r => r.isValid)).toEqual(Array(12).fill(true));
    expect(results.map(r => r.identifier)).toEqual(entries.map(e => e.identifier));
    expect(peak).toBeLessThanOrEqual(3);
  });

  it('ships the LICENSE and CHANGELOG the README links to', () => {
    const pkg = JSON.parse(readFileSync(repoFile('package.json'), 'utf8'));
    expect(existsSync(repoFile('LICENSE'))).toBe(true);
    expect(pkg.files).toEqual(expect.arrayContaining(['LICENSE', 'CHANGELOG.md']));
    const readme = readFileSync(repoFile('README.md'), 'utf8');
    expect(readme).not.toMatch(/pending publish/);
    expect(readme).not.toMatch(/npub1\.\.\./);
  });
});

describe('checker follow-ups (2026-11-10)', () => {
  it('rejects non-ASCII before lowercasing (Kelvin sign would fold to k)', () => {
    expect('exampl\u212a.com'.toLowerCase()).toBe('examplk.com'); // sanity: toLowerCase folds U+212A
    expect(parseNip05Identifier('bob@exampl\u212a.com')).toBeNull();
    expect(parseNip05Identifier('\u212aim@example.com')).toBeNull();
  });

  it('bad numeric options fall back to defaults', async () => {
    for (const bad of [NaN, Infinity, -1, 0, '5' as unknown as number]) {
      const fetch = jsonFetch({ names: { bob: ALICE } });
      const v = new MetadataValidator({
        fetch,
        verificationTimeout: bad,
        maxResponseBytes: bad,
        batchConcurrency: bad,
        maxCacheEntries: bad
      });
      const [r] = await v.verifyBatch([{ identifier: 'bob@example.com', pubkey: ALICE }]);
      expect(r.isValid, String(bad)).toBe(true);
      await expect(resolveNip05('bob@example.com', { fetch, timeoutMs: bad, maxResponseBytes: bad })).resolves.toMatchObject({ pubkey: ALICE });
    }
    const c = new Cache<number>(3600, NaN);
    c.set('a', 1);
    expect(c.get('a')).toBe(1);
  });

  it('verifyBatch returns invalid results for malformed entries instead of rejecting', async () => {
    const v = new MetadataValidator({ fetch: jsonFetch({ names: { bob: ALICE } }) });
    const res = await v.verifyBatch([null, undefined, {}, { identifier: 'bob@example.com', pubkey: ALICE }] as never);
    expect(res.map(r => r.isValid)).toEqual([false, false, false, true]);
  });

  it('a throwing watchStatus callback does not become an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const v = new MetadataValidator({ fetch: jsonFetch({ names: { bob: ALICE } }) });
    let calls = 0;
    const stop = v.watchStatus('bob@example.com', ALICE, () => {
      calls++;
      throw new Error('callback boom');
    }, 10);
    await new Promise(r => setTimeout(r, 60));
    stop();
    await new Promise(r => setTimeout(r, 10));
    process.off('unhandledRejection', unhandled);
    expect(calls).toBeGreaterThan(0);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
