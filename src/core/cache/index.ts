import { LRUCache } from 'lru-cache';
import { logger } from '../logger';

export interface Cache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Atomic counter, used for namespace versions (O(1) invalidation). */
  incr(key: string): Promise<number>;
  /** get → miss → single-flight loader → set. Concurrent misses share one loader call. */
  wrap<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T>;
}

/**
 * In-process cache (lru-cache). Per-instance: on a multi-instance/serverless deployment each instance
 * has its own copy, so TTLs bound staleness. Cached values must be treated as immutable.
 */
export class MemoryCache implements Cache {
  private readonly store = new LRUCache<string, { value: unknown }>({ max: 5000 });
  private readonly counters = new Map<string, number>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  async get<T>(key: string): Promise<T | undefined> {
    const hit = this.store.get(key);
    return hit ? (hit.value as T) : undefined;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value }, { ttl: ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async incr(key: string): Promise<number> {
    const next = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, next);
    return next;
  }

  /** Current version of a namespace (0 when never bumped). */
  async version(key: string): Promise<number> {
    return this.counters.get(key) ?? 0;
  }

  async wrap<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    const hit = this.store.get(key);
    if (hit) {
      logger.debug({ key }, 'cache hit');
      return hit.value as T;
    }
    const pending = this.inflight.get(key);
    if (pending) return pending as Promise<T>;
    const promise = loader()
      .then(async (value) => {
        await this.set(key, value, ttlSeconds);
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, promise);
    logger.debug({ key }, 'cache miss');
    return promise;
  }

  clear(): void {
    this.store.clear();
    this.counters.clear();
  }
}

export const cache = new MemoryCache();

/** Namespace versions: bumping the counter makes every key built from it unreachable (O(1) invalidation). */
export const CACHE_NS = {
  analytics: 'ns:analytics',
  doctorFacets: 'ns:doctor-facets',
  taxonomies: 'ns:taxonomies',
} as const;

export async function versionedKey(
  ns: (typeof CACHE_NS)[keyof typeof CACHE_NS],
  suffix: string,
): Promise<string> {
  return `${ns}:v${await cache.version(ns)}:${suffix}`;
}

export const bumpNamespace = (ns: (typeof CACHE_NS)[keyof typeof CACHE_NS]): Promise<number> =>
  cache.incr(ns);
