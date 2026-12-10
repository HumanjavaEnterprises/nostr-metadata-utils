# nostr-metadata-utils

NIP-05 verification for Nostr: check that a `name@domain` identifier really belongs to the pubkey that claims it, plus a small verification badge.

Standard Web APIs only (`fetch`, `AbortController`, streams), no runtime dependencies. Runs on Node >= 22.12 and Cloudflare Workers.

This package handles NIP-05 only (no NIP-11 or kind-0 parsing).

## Installation

```bash
npm install nostr-metadata-utils
```

## Usage

### Verify a claim

A NIP-05 identifier is only meaningful together with the pubkey that claims it
(for example, the author of the kind-0 event whose `nip05` field you are
showing). `verify()` requires that pubkey and is valid only when the domain's
`/.well-known/nostr.json` lists the name for exactly that key.

Works with `import` and, since 0.3.0, `require`:

```javascript
const { MetadataValidator } = require('nostr-metadata-utils');
```

```typescript
import { MetadataValidator } from 'nostr-metadata-utils';

const validator = new MetadataValidator({
  cacheTimeout: 3600,        // seconds a successful lookup is cached
  verificationTimeout: 5000  // ms for the whole well-known request
});

// kind0.pubkey is the 64-char hex pubkey of the event author
const result = await validator.verify('bob@example.com', kind0.pubkey);
// {
//   identifier: 'bob@example.com',
//   isValid: true,
//   pubkey: 'b0635d6a9851d3aed0cd6c495b282167acf761729078d975fc341b22650b07b9',
//   relays: ['wss://relay.example.com'],
//   timestamp: 1762800000000
// }
// On failure: { identifier, isValid: false, error: '...', timestamp }

// Batch verification (at most `batchConcurrency` requests at once, default 5)
const results = await validator.verifyBatch([
  { identifier: 'user1@example.com', pubkey: pubkey1 },
  { identifier: 'user2@example.com', pubkey: pubkey2 }
]);
```

### Resolve without a claim

```typescript
import { resolveNip05, parseNip05Identifier } from 'nostr-metadata-utils';

parseNip05Identifier('Bob@Example.com'); // { name: 'bob', domain: 'example.com' }
parseNip05Identifier('bob@example.com/x.json?'); // null

const { pubkey, relays } = await resolveNip05('bob@example.com'); // throws on any failure
```

`resolveNip05` only tells you what the domain says. Compare the returned pubkey with the claimant's yourself, or use `verify()`.

### Badge

```typescript
const svg = await validator.generateBadge('bob@example.com', kind0.pubkey, {
  colors: { background: '#1a1a1a', text: '#ffffff', border: '#333333' }
});
```

Colors must be hex (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`); anything else throws a `TypeError`.

### Status monitoring

```typescript
const stop = validator.watchStatus('bob@example.com', kind0.pubkey, (status) => {
  console.log('Verification status:', status.isValid);
}, 60_000);
// later
stop();
```

## How verification works

- The identifier is parsed strictly: local part `a-z0-9-_.` (case-insensitive, lowercased), domain a bare hostname (no path, query, fragment, port, credentials, IP literal or `localhost`).
- It fetches `https://<domain>/.well-known/nostr.json?name=<name>` with `redirect: 'manual'` and treats any redirect response as a failure (NIP-05: redirects must be ignored), with a timeout and a response size cap (64 KiB by default).
- The listed value must be 64-char hex and must equal the claimed pubkey.
- There is no DNS TXT fallback: NIP-05 defines none.
- Any failure returns `isValid: false` with an `error`; `verify()` never throws.
- Server-side SSRF: IP literals (including hex/short IPv4 forms) and `localhost` are refused, but a public hostname that *resolves* to a private or loopback address cannot be blocked at this layer (it would need DNS resolution, which Workers do not expose). If you verify untrusted identifiers from inside a private network, restrict egress at the network layer.

## API

### `new MetadataValidator(options?)`

- `cacheTimeout`: seconds a successful lookup is cached (default 3600)
- `maxCacheEntries`: cache size limit (default 1000)
- `verificationTimeout`: ms for the whole well-known request (default 5000)
- `maxResponseBytes`: maximum well-known response size (default 65536)
- `batchConcurrency`: maximum concurrent requests in `verifyBatch` (default 5)
- `fetch`: custom fetch implementation (default `globalThis.fetch`)

Methods:

- `verify(identifier: string, pubkey: string): Promise<VerificationResult>`
- `verifyBatch(entries: { identifier: string; pubkey: string }[]): Promise<VerificationResult[]>`
- `generateBadge(identifier: string, pubkey: string, options?: BadgeOptions): Promise<string>`
- `watchStatus(identifier: string, pubkey: string, callback: (status: VerificationResult) => void, intervalMs?: number): () => void`

### Functions

- `parseNip05Identifier(identifier): { name, domain } | null`
- `resolveNip05(identifier, { fetch?, timeoutMs?, maxResponseBytes? }): Promise<{ pubkey, relays }>`
- `normalizePubkey(value): string | undefined`

See [CHANGELOG.md](CHANGELOG.md) for breaking changes in 0.4.0.

## Contributing

Contributions are welcome. See the [Contributing Guide](https://github.com/HumanjavaEnterprises/nostr-metadata-utils/blob/main/CONTRIBUTING.md).

## License

MIT, see [LICENSE](LICENSE).

---

## Support

☕ If this project saved you time or taught you something, you can [buy me a coffee](https://buymeacoffee.com/vveerrgg). Built and shared freely by [@vveerrgg](https://github.com/vveerrgg).
