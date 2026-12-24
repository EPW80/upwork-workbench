export const UPWORK_MCP_URL = "https://mcp.upwork.com/mcp";
export const APP_NAME = "upwork-workbench";
export const APP_VERSION = "0.1.0";
export const LOOPBACK_HOST = "127.0.0.1";
export const DEFAULT_PORT = 3000;
export const CACHE_TTL_MS = 15 * 60 * 1000;
export const UPSTREAM_TIMEOUT_MS = 20_000;
export const MODEL_TIMEOUT_MS = 30_000;

export function appPort(): number {
  const raw = process.env.PORT ?? process.env.NEXT_PUBLIC_APP_PORT;
  const parsed = raw ? Number(raw) : DEFAULT_PORT;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PORT;
}

export function appOrigin(): string {
  return `http://${LOOPBACK_HOST}:${appPort()}`;
}

export function oauthRedirectUrl(): string {
  return `${appOrigin()}/api/oauth/callback`;
}
