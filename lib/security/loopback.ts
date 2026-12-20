const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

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

export function loopbackRejection(request: Request): Response | null {
  const host = request.headers.get("host");
  if (!host || !isLoopbackHostname(hostnameFromHostHeader(host))) {
    return Response.json(
      { error: "This MCP endpoint accepts loopback hosts only." },
      { status: 403 },
    );
  }

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).hostname;
      if (!isLoopbackHostname(originHost)) {
        return Response.json(
          { error: "This MCP endpoint accepts loopback origins only." },
          { status: 403 },
        );
      }
    } catch {
      return Response.json({ error: "Invalid Origin header." }, { status: 403 });
    }
  }

  return null;
}
