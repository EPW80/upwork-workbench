import { afterEach, describe, expect, it, vi } from "vitest";
import { CACHE_TTL_MS } from "../lib/config";
import {
  cacheClear,
  cacheGet,
  cacheSet,
  cacheWriter,
  sweepCache,
} from "../lib/mcp/cache";

describe("in-memory cache", () => {
  afterEach(() => {
    cacheClear();
    vi.useRealTimers();
  });

  it("returns a stored value until the TTL expires", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    cacheSet("org_a:dashboard", { connects: 12 });
    expect(cacheGet("org_a:dashboard")).toEqual({ connects: 12 });

    vi.setSystemTime(Date.now() + CACHE_TTL_MS);
    expect(cacheGet("org_a:dashboard")).toBeUndefined();
  });

  it("discards a delayed cache write after account invalidation", () => {
    const write = cacheWriter();
    cacheClear();
    write("org_a:dashboard", { connects: 9 });
    expect(cacheGet("org_a:dashboard")).toBeUndefined();
  });

  it("keeps accounts separate by key", () => {
    cacheSet("org_a:dashboard", { connects: 1 });
    cacheSet("org_b:dashboard", { connects: 9 });
    expect(cacheGet("org_a:dashboard")).toEqual({ connects: 1 });
    expect(cacheGet("org_b:dashboard")).toEqual({ connects: 9 });
  });

  it("clears every entry and sweeps expired ones", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    cacheSet("a", 1);
    cacheSet("b", 2);
    sweepCache();
    expect(cacheGet("a")).toBe(1);

    vi.setSystemTime(Date.now() + CACHE_TTL_MS);
    sweepCache();
    expect(cacheGet("a")).toBeUndefined();
    expect(cacheGet("b")).toBeUndefined();

    cacheSet("c", 3);
    cacheClear();
    expect(cacheGet("c")).toBeUndefined();
  });
});
