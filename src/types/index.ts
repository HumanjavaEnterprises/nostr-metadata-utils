import type { FetchLike } from '../core/nip05.js';

export interface VerificationOptions {
  /** Cache lifetime for successful resolutions, in seconds (default 3600). */
  cacheTimeout?: number;
  /** Maximum number of cached resolutions (default 1000). */
  maxCacheEntries?: number;
  /** Whole-request timeout for the well-known fetch, in ms (default 5000). */
  verificationTimeout?: number;
  /** Maximum accepted well-known response size, in bytes (default 65536). */
  maxResponseBytes?: number;
  /** Maximum concurrent requests in verifyBatch (default 5). */
  batchConcurrency?: number;
  /** fetch implementation (default: globalThis.fetch). */
  fetch?: FetchLike;
}

export interface VerificationResult {
  /** The identifier as passed in. */
  identifier: string;
  /** True only when the domain lists the name for exactly the claimed pubkey. */
  isValid: boolean;
  /** The verified pubkey (64-char lowercase hex); set only when isValid. */
  pubkey?: string;
  /** Relays the domain lists for the verified pubkey; set only when isValid. */
  relays?: string[];
  /** Why verification failed. */
  error?: string;
  timestamp: number;
}

export interface BatchEntry {
  identifier: string;
  /** The pubkey that claims the identifier (e.g. the author of the kind-0). */
  pubkey: string;
}

export interface BadgeOptions {
  /** Hex colors only (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`); anything else throws. */
  colors?: {
    background?: string;
    text?: string;
    border?: string;
  };
}

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  expires: number;
}
