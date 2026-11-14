import { env } from '../config/env.js';
import { logger } from '../logging/logger.js';

/**
 * In-process TTL cache for read-heavy, rarely-changing data (games, prices,
 * banners, active draws). Each Node process has its own copy, so entries must
 * use short TTLs and be invalidated when admins change the underlying data.
 *
 * `getOrLoad` is single-flight: when an entry expires under load, only one
 * caller hits the database and all concurrent callers await that same promise
 * (prevents a cache stampede when thousands of users open the home screen).
 */
interface Entry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache {
  private readonly entries = new Map<string, Entry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private hits = 0;
  private misses = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly enabled = true,
  ) {}

  get<T>(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlSeconds: number): void {
    if (!this.enabled || ttlSeconds <= 0) return;
    if (this.entries.size >= this.maxEntries && !this.entries.has(key)) {
      // Evict the oldest inserted entry (Map preserves insertion order).
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async getOrLoad<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    if (this.enabled) {
      const cached = this.get<T>(key);
      if (cached !== undefined) {
        this.hits++;
        return cached;
      }
      const pending = this.inflight.get(key);
      if (pending) return pending as Promise<T>;
    }

    this.misses++;
    const promise = loader()
      .then((value) => {
        this.set(key, value, ttlSeconds);
        return value;
      })
      .finally(() => this.inflight.delete(key));
    if (this.enabled) this.inflight.set(key, promise);
    return promise;
  }

  /** Removes one key, or every key starting with `prefix:` when `prefix` ends with ':' . */
  invalidate(keyOrPrefix: string): void {
    if (keyOrPrefix.endsWith(':')) {
      for (const key of this.entries.keys()) if (key.startsWith(keyOrPrefix)) this.entries.delete(key);
    } else {
      this.entries.delete(keyOrPrefix);
    }
    logger.debug({ key: keyOrPrefix }, 'cache invalidated');
  }

  clear(): void {
    this.entries.clear();
    this.inflight.clear();
  }

  stats() {
    return { entries: this.entries.size, hits: this.hits, misses: this.misses };
  }
}

export const cache = new TtlCache(env.CACHE_MAX_ENTRIES, env.CACHE_ENABLED);
