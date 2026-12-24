import { createMcpHandler } from "@modelcontextprotocol/server";
import { createWorkbenchServer } from "@/lib/mcp/bridge-server";
import { loopbackRejection } from "@/lib/security/loopback";

const handler = createMcpHandler(() => createWorkbenchServer());

export async function handleWorkbenchMcp(request: Request): Promise<Response> {
  const denied = loopbackRejection(request);
  if (denied) return denied;
  const response = await handler.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store, no-transform");
  // Copy the original body/status/headers so streaming and no-transform remain intact.
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
