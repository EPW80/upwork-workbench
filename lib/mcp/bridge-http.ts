import { createMcpHandler } from "@modelcontextprotocol/server";
import { createWorkbenchServer } from "@/lib/mcp/bridge-server";
import { loopbackRejection } from "@/lib/security/loopback";

const handler = createMcpHandler(() => createWorkbenchServer());

export async function handleWorkbenchMcp(request: Request): Promise<Response> {
  const denied = loopbackRejection(request);
  if (denied) return denied;
  return handler.fetch(request);
}
