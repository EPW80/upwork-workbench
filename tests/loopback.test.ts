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
  });

  it("allows a loopback request with no Origin", () => {
    const denied = loopbackRejection(
      new Request("http://127.0.0.1:3001/api/mcp", {
        headers: { host: "127.0.0.1:3001" },
      }),
    );
    expect(denied).toBeNull();
  });
});
