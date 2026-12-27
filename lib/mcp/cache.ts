import { CACHE_TTL_MS } from "@/lib/config";

type CacheEntry = {
  storedAt: number;
  value: unknown;
};

// Kept on globalThis so every route handler and the MCP bridge share one cache
// and one invalidation path, mirroring the session state in lib/mcp/session.ts.
const globalCache = globalThis as typeof globalThis & {
  __upworkWorkbenchCache?: Map<string, CacheEntry>;
};

function store(): Map<string, CacheEntry> {
  if (!globalCache.__upworkWorkbenchCache) {
    globalCache.__upworkWorkbenchCache = new Map();
  }
  return globalCache.__upworkWorkbenchCache;
}

export function cacheGet<T>(key: string): T | undefined {
  const entries = store();
  const entry = entries.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.storedAt >= CACHE_TTL_MS) {
    entries.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function cacheSet(key: string, value: unknown): void {
  store().set(key, { storedAt: Date.now(), value });
}

// A delayed read must never repopulate an invalidated cache.
export function cacheWriter() {
  const entries = store();
  return (key: string, value: unknown) => {
    if (entries === store()) cacheSet(key, value);
  };
}

export function cacheDrop(key: string) {
  const entries = new Map(store());
  entries.delete(key);
  globalCache.__upworkWorkbenchCache = entries;
}

export function cacheClear(): void {
  globalCache.__upworkWorkbenchCache = new Map();
}

export function sweepCache(): void {
  const entries = store();
  const now = Date.now();
  for (const [key, entry] of entries) {
    if (now - entry.storedAt >= CACHE_TTL_MS) {
      entries.delete(key);
    }
  }
}
