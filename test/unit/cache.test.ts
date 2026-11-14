import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../../src/common/cache.js';

describe('TtlCache', () => {
  it('loads once and serves later calls from memory', async () => {
    const cache = new TtlCache(10);
    const loader = vi.fn(async () => ({ games: 3 }));
    await cache.getOrLoad('games', 30, loader);
    await cache.getOrLoad('games', 30, loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('is single-flight: 1000 concurrent misses trigger one load', async () => {
    const cache = new TtlCache(10);
    let calls = 0;
    const loader = async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return 'value';
    };
    const results = await Promise.all(Array.from({ length: 1000 }, () => cache.getOrLoad('hot', 30, loader)));
    expect(calls).toBe(1);
    expect(new Set(results)).toEqual(new Set(['value']));
  });

  it('expires entries after the TTL', async () => {
    vi.useFakeTimers();
    const cache = new TtlCache(10);
    cache.set('k', 1, 1);
    expect(cache.get('k')).toBe(1);
    vi.advanceTimersByTime(1001);
    expect(cache.get('k')).toBeUndefined();
    vi.useRealTimers();
  });

  it('does not cache failed loads', async () => {
    const cache = new TtlCache(10);
    await expect(cache.getOrLoad('k', 30, async () => Promise.reject(new Error('db down')))).rejects.toThrow('db down');
    await expect(cache.getOrLoad('k', 30, async () => 'ok')).resolves.toBe('ok');
  });

  it('invalidates single keys and prefixes', () => {
    const cache = new TtlCache(10);
    cache.set('games:agent:0', 1, 30);
    cache.set('games:agent:8', 2, 30);
    cache.set('banners', 3, 30);
    cache.invalidate('games:');
    expect(cache.get('games:agent:0')).toBeUndefined();
    expect(cache.get('games:agent:8')).toBeUndefined();
    expect(cache.get('banners')).toBe(3);
  });

  it('evicts the oldest entry when full', () => {
    const cache = new TtlCache(2);
    cache.set('a', 1, 30);
    cache.set('b', 2, 30);
    cache.set('c', 3, 30);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('c')).toBe(3);
  });
});
