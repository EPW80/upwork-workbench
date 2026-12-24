const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const DENIED_HEADERS = { "Cache-Control": "no-store" };

export function hostnameFromHostHeader(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed : trimmed.slice(1, end);
  }
  const colon = trimmed.lastIndexOf(":");
  if (colon > -1 && trimmed.indexOf(":") === colon) {
    return trimmed.slice(0, colon);
  }
  return trimmed;
}

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.trim().toLowerCase());
}

export type LoopbackOptions = {
  // Top-level navigations (the OAuth callback) can report `Origin: null` on a
  // cross-site redirect. Those routes are protected by OAuth state + PKCE, so
  // only the Host check applies to them.
  allowNullOrigin?: boolean;
};

export function loopbackRejection(
  request: Request,
  options?: LoopbackOptions,
): Response | null {
  const host = request.headers.get("host");
  if (!host || !isLoopbackHostname(hostnameFromHostHeader(host))) {
    return Response.json(
      { error: "This MCP endpoint accepts loopback hosts only." },
      { status: 403, headers: DENIED_HEADERS },
    );
  }

  const origin = request.headers.get("origin");
  if (origin) {
    if (options?.allowNullOrigin && origin === "null") return null;
    try {
      const originHost = new URL(origin).hostname;
      if (!isLoopbackHostname(originHost)) {
        return Response.json(
          { error: "This MCP endpoint accepts loopback origins only." },
          { status: 403, headers: DENIED_HEADERS },
        );
      }
    } catch {
      return Response.json(
        { error: "Invalid Origin header." },
        { status: 403, headers: DENIED_HEADERS },
      );
    }
  }

  return null;
}
