import { CACHE_MAX_AGE_MS, CACHE_TTL_MS } from "@/lib/config";

type CacheEntry = {
  storedAt: number;
  value: unknown;
};

const store = new Map<string, CacheEntry>();

export function cacheGet<T>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  const age = Date.now() - entry.storedAt;
  if (age > CACHE_TTL_MS || age > CACHE_MAX_AGE_MS) {
    store.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function cacheSet(key: string, value: unknown): void {
  store.set(key, { storedAt: Date.now(), value });
}

export function cacheClear(): void {
  store.clear();
}

export function sweepCache(): void {
  const now = Date.now();
  for (const [key, entry] of store) {
    if (now - entry.storedAt > CACHE_MAX_AGE_MS) {
      store.delete(key);
    }
  }
}
