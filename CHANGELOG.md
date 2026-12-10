# Changelog

All notable changes to this project will be documented in this file.

## [0.4.0] - 2026-12-09

Security release from the 2026-11-10 review. 0.3.x and earlier are not safe as a verification primitive: upgrade.

### Breaking
- **Node.js 22.12 or newer is required** (`engines`). Node 20 is past end of life. CI now runs on Node 22, 24 and 26.
- **`verify(identifier, pubkey)` now requires the claimed pubkey** and is valid only when the domain lists the name for exactly that key. Before, any name the domain listed (for any key) verified, so a kind-0 claiming `jack@cash.app` under someone else's key showed as verified. A missing or malformed pubkey fails closed.
- `verifyBatch` takes `{ identifier, pubkey }[]` instead of `string[]`, and runs at most `batchConcurrency` (default 5) requests at once.
- `generateBadge(identifier, pubkey, options)` and `watchStatus(identifier, pubkey, callback, intervalMs = 60000)` take the pubkey too. `watchStatus` no longer uses `verificationTimeout` as its interval.
- **DNS TXT fallback removed**, along with the `DNSValidator` export, the hand-rolled UDP resolver, the hard-coded public resolvers and the `dns-packet` dependency. NIP-05 defines no TXT mechanism; the fallback turned a TLS check into spoofable plaintext UDP (query id and question name were never checked).
- Options `checkDNS`, `checkRelays`, `validateSignature` and `retryAttempts` are removed and now throw a `TypeError` if passed. They were never implemented (`checkDNS: false` made every identifier valid).
- `VerificationResult` drops `dnsValid` / `relaysValid` / `signatureValid`; `pubkey` is set only when `isValid`; `relays` added.
- `BadgeOptions` drops the unused `style` / `size` / `animation`. Colors must be hex or `generateBadge` throws a `TypeError`.
- Identifiers are parsed strictly (see Fixed), ASCII only; identifiers that used to "work" with odd characters, ports or paths are now rejected.

### Fixed
- Strict NIP-05 identifier parsing: local part `a-z0-9-_.`, lowercased (NIP-05 names are case-insensitive, so `BOB@d` now matches `names.bob`); the domain must be a bare hostname. `bob@victim.example/uploads/evil.json?` used to fetch an attacker-chosen path and verify.
- The well-known fetch no longer follows redirects (NIP-05): it uses `redirect: 'manual'` (Workers reject `'error'`) and treats any 3xx / opaque redirect as failure.
- Whole-request timeout (`verificationTimeout`, now actually used) and a response size cap (`maxResponseBytes`, default 64 KiB). IP literals (including hex / short IPv4 forms such as `0x7f.0x1`) and `localhost` are refused; names that resolve to private addresses are not (use egress controls).
- `generateBadge` can no longer inject SVG/HTML through color options. `border` is now applied.
- No more console output.
- `watchStatus`: a throwing callback no longer causes an unhandled rejection; the timer is unref'd on Node.
- Non-finite, NaN or non-positive numeric options fall back to their defaults (`cacheTimeout: 0` is allowed and turns caching off); `verifyBatch` tolerates malformed entries (returns an invalid result).
- The cache stores lookups, not verdicts, and is bounded (`maxCacheEntries`, default 1000).

### Added
- `resolveNip05()`, `parseNip05Identifier()`; injectable `fetch` option; relays from `nostr.json` are returned.
- `CHANGELOG.md` is now in the package. `workerd` / `browser` export conditions; `sideEffects: false`.

## [0.3.0] - 2026-12-07

### Added
- CommonJS support: `require("nostr-metadata-utils")` now works alongside `import`.
  The build adds `dist/cjs`, marked with its own `package.json`, with its own type
  declarations, so TypeScript projects that use `require` get CommonJS types.

### Changed
- `main` points at the CommonJS build, for older tools that ignore `exports`.
- The build clears `dist` first, so files from earlier builds are not published.

### Security
- Development tools updated; no change to what the package depends on.

## [0.2.2] - 2026-07-17

### Fixed
- **verify() could never return `isValid: true` with default options.** The
  overall validity was computed by AND-ing over relay and signature checks that
  are not implemented yet, so their results stayed `undefined` and forced every
  verification to fail. Unevaluated checks no longer count against validity: a
  check now only fails verification when it actually evaluated to `false`.
  NIP-05 verification via `.well-known/nostr.json` now works under default
  options.
- **Resolved pubkeys are now validated as 32-byte lowercase hex.** Previously a
  domain could return an npub-form string, wrong-length hex, or arbitrary
  garbage in `.well-known/nostr.json` (or a DNS TXT record) and it would be
  reported as a verified pubkey. Both extraction paths now validate and
  normalize (trim + lowercase) the value against `/^[0-9a-f]{64}$/` per
  NIP-05/NIP-01 and reject non-conforming values.
- Well-known responses with a non-OK HTTP status are no longer parsed; they
  fall back to DNS TXT records. When the well-known document answers
  authoritatively for the requested name but with an invalid pubkey, the
  identifier is rejected rather than silently falling back.
- Usernames are URL-encoded when building the `.well-known/nostr.json` query.

### Added
- Exported `normalizePubkey()` helper.
- Deterministic test suite: the `.well-known` fetch and DNS TXT queries are
  mocked, with a real positive case (valid mapping verifies under default
  options) and negative cases (mismatched name, npub-form, malformed hex,
  TXT-fallback variants).

## [0.2.1] and earlier

See git history.
