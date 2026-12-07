# nostr-metadata-utils

A comprehensive utility library for handling Nostr metadata, including enhanced NIP-05 verification and badge generation.

> **Release note — v0.2.2 (staged, pending publish).** Part of the coordinated
> 2026-07 correctness pass across the Nostr library family, verified against a
> shared known-answer vector set (NIP-44 v2 / NIP-49 / NIP-19 TLV / BIP-340). This
> release fixes NIP-05 verification (default-options validity) and enforces 32-byte
> hex pubkey validation on resolved identifiers — see [CHANGELOG.md](CHANGELOG.md).
> The family dogfoods only its own libraries — no upstream `nostr-tools` dependency.

## Features

- 🔍 NIP-05 verification via both well-known URL and DNS TXT records
- 🎯 Multiple DNS server fallback (Google, Cloudflare, Quad9)
- 🏷️ Verification badge generation
- 📦 Built-in caching system
- 🚀 Batch verification support
- 📊 Status monitoring capabilities

## Installation

```bash
npm install nostr-metadata-utils
```

## Usage

### Basic Verification

Works with `import` and, from 0.3.0, `require`:

```javascript
const { MetadataValidator } = require('nostr-metadata-utils');
```

```typescript
import { MetadataValidator } from 'nostr-metadata-utils';

const validator = new MetadataValidator({
  cacheTimeout: 3600,  // 1 hour
  retryAttempts: 3,
  verificationTimeout: 5000
});

// Verify a single identifier
const result = await validator.verify('username@domain.com');
console.log(result);
// {
//   identifier: 'username@domain.com',
//   isValid: true,
//   pubkey: 'npub1...',
//   dnsValid: true,
//   timestamp: 1645356789
// }

// Batch verification
const results = await validator.verifyBatch([
  'user1@domain.com',
  'user2@domain.com'
]);
```

### Badge Generation

```typescript
const badge = await validator.generateBadge('username@domain.com', {
  style: 'modern',
  size: 'large',
  colors: {
    background: '#1a1a1a',
    text: '#ffffff',
    border: '#333333'
  }
});
```

### Status Monitoring

```typescript
validator.watchStatus('username@domain.com', (status) => {
  console.log('Verification status changed:', status);
});
```

## API Documentation

### MetadataValidator

#### Constructor Options

- `cacheTimeout`: Cache duration in seconds (default: 3600)
- `retryAttempts`: Number of retry attempts for failed verifications (default: 3)
- `verificationTimeout`: Timeout for verification requests in ms (default: 5000)
- `checkDNS`: Enable DNS verification (default: true)
- `checkRelays`: Enable relay verification (default: true)
- `validateSignature`: Enable signature validation (default: true)

#### Methods

- `verify(identifier: string): Promise<VerificationResult>`
- `verifyBatch(identifiers: string[]): Promise<VerificationResult[]>`
- `generateBadge(identifier: string, options?: BadgeOptions): Promise<string>`
- `watchStatus(identifier: string, callback: (status: VerificationResult) => void): () => void`

## Contributing

Contributions are welcome! Please read our [Contributing Guide](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Built with TypeScript
- Inspired by the Nostr community
- Uses DNS resolution techniques from various open-source projects
