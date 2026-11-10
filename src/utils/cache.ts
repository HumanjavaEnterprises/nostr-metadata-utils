import { CacheEntry } from '../types/index.js';
import { positiveOr } from './options.js';

export class Cache<T> {
  private store: Map<string, CacheEntry<T>>;
  private defaultTTL: number;
  private maxEntries: number;

  constructor(defaultTTLSeconds: number = 3600, maxEntries: number = 1000) {
    this.store = new Map();
    this.defaultTTL = defaultTTLSeconds * 1000; // Convert to milliseconds
    this.maxEntries = Math.max(1, Math.floor(positiveOr(maxEntries, 1000)));
  }

  get size(): number {
    return this.store.size;
  }

  set(key: string, value: T, ttl: number = this.defaultTTL): void {
    const now = Date.now();
    this.store.delete(key);
    if (this.store.size >= this.maxEntries) {
      this.cleanup();
    }
    while (this.store.size >= this.maxEntries) {
      // Map iterates in insertion order: evict the oldest entry.
      const oldest = this.store.keys().next().value as string;
      this.store.delete(oldest);
    }
    this.store.set(key, {
      data: value,
      timestamp: now,
      expires: now + ttl
    });
  }

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }

    if (Date.now() > entry.expires) {
      this.store.delete(key);
      return null;
    }

    return entry.data;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.expires) {
        this.store.delete(key);
      }
    }
  }
}
