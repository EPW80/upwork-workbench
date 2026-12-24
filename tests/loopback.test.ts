import { describe, expect, it } from "vitest";
import {
  hostnameFromHostHeader,
  isLoopbackHostname,
  loopbackRejection,
} from "../lib/security/loopback";

describe("loopback MCP guard", () => {
  it("accepts loopback hosts and rejects public hosts", () => {
    expect(hostnameFromHostHeader("127.0.0.1:3001")).toBe("127.0.0.1");
    expect(hostnameFromHostHeader("[::1]:3001")).toBe("::1");
    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("example.com")).toBe(false);
  });

  it("rejects a public Host header", () => {
    const denied = loopbackRejection(
      new Request("http://example.com/api/mcp", {
        headers: { host: "example.com" },
      }),
    );
    expect(denied?.status).toBe(403);
    expect(denied?.headers.get("Cache-Control")).toBe("no-store");
  });

  it("allows a loopback request with no Origin", () => {
    const denied = loopbackRejection(
      new Request("http://127.0.0.1:3001/api/mcp", {
        headers: { host: "127.0.0.1:3001" },
      }),
    );
    expect(denied).toBeNull();
  });

  it("rejects a non-loopback Origin even with a loopback Host", () => {
    // Covers the proxy guard on every /api route and the /api/mcp handler:
    // a page on the public web cannot drive the local Upwork session.
    const denied = loopbackRejection(
      new Request("http://127.0.0.1:3001/api/jobs", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3001",
          origin: "https://evil.example.com",
        },
      }),
    );
    expect(denied?.status).toBe(403);
  });

  it("allows a loopback Origin", () => {
    const denied = loopbackRejection(
      new Request("http://127.0.0.1:3001/api/jobs", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3001",
          origin: "http://127.0.0.1:3001",
        },
      }),
    );
    expect(denied).toBeNull();
  });

  it("rejects a malformed Origin header", () => {
    const denied = loopbackRejection(
      new Request("http://127.0.0.1:3001/api/jobs", {
        headers: { host: "127.0.0.1:3001", origin: "not-a-url" },
      }),
    );
    expect(denied?.status).toBe(403);
  });

  it("allows a null Origin only when the guard opts in for the OAuth callback", () => {
    const callback = new Request(
      "http://127.0.0.1:3001/api/oauth/callback?code=x&state=y",
      { headers: { host: "127.0.0.1:3001", origin: "null" } },
    );
    // Default guard rejects a null Origin.
    expect(loopbackRejection(callback)).not.toBeNull();
    // proxy.ts opts in only for /api/oauth/callback.
    expect(loopbackRejection(callback, { allowNullOrigin: true })).toBeNull();

    // A non-loopback Host is still rejected even with the opt-in.
    const wrongHost = new Request(
      "http://example.com/api/oauth/callback?code=x&state=y",
      { headers: { host: "example.com", origin: "null" } },
    );
    expect(
      loopbackRejection(wrongHost, { allowNullOrigin: true })?.status,
    ).toBe(403);
  });
});
