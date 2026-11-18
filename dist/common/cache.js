import { env } from '../config/env.js';
import { logger } from '../logging/logger.js';
export class TtlCache {
    maxEntries;
    enabled;
    entries = new Map();
    inflight = new Map();
    hits = 0;
    misses = 0;
    constructor(maxEntries, enabled = true) {
        this.maxEntries = maxEntries;
        this.enabled = enabled;
    }
    get(key) {
        const entry = this.entries.get(key);
        if (!entry)
            return undefined;
        if (entry.expiresAt <= Date.now()) {
            this.entries.delete(key);
            return undefined;
        }
        return entry.value;
    }
    set(key, value, ttlSeconds) {
        if (!this.enabled || ttlSeconds <= 0)
            return;
        if (this.entries.size >= this.maxEntries && !this.entries.has(key)) {
            // Evict the oldest inserted entry (Map preserves insertion order).
            const oldest = this.entries.keys().next().value;
            if (oldest !== undefined)
                this.entries.delete(oldest);
        }
        this.entries.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    }
    async getOrLoad(key, ttlSeconds, loader) {
        if (this.enabled) {
            const cached = this.get(key);
            if (cached !== undefined) {
                this.hits++;
                return cached;
            }
            const pending = this.inflight.get(key);
            if (pending)
                return pending;
        }
        this.misses++;
        const promise = loader()
            .then((value) => {
            this.set(key, value, ttlSeconds);
            return value;
        })
            .finally(() => this.inflight.delete(key));
        if (this.enabled)
            this.inflight.set(key, promise);
        return promise;
    }
    /** Removes one key, or every key starting with `prefix:` when `prefix` ends with ':' . */
    invalidate(keyOrPrefix) {
        if (keyOrPrefix.endsWith(':')) {
            for (const key of this.entries.keys())
                if (key.startsWith(keyOrPrefix))
                    this.entries.delete(key);
        }
        else {
            this.entries.delete(keyOrPrefix);
        }
        logger.debug({ key: keyOrPrefix }, 'cache invalidated');
    }
    clear() {
        this.entries.clear();
        this.inflight.clear();
    }
    stats() {
        return { entries: this.entries.size, hits: this.hits, misses: this.misses };
    }
}
export const cache = new TtlCache(env.CACHE_MAX_ENTRIES, env.CACHE_ENABLED);
//# sourceMappingURL=cache.js.map