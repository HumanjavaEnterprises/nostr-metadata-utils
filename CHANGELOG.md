# Changelog

All notable changes to this project will be documented in this file.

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
