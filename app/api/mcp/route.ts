import { handleWorkbenchMcp } from "@/lib/mcp/bridge-http";

export async function GET(request: Request) {
  return handleWorkbenchMcp(request);
}

export async function POST(request: Request) {
  return handleWorkbenchMcp(request);
}

export async function DELETE(request: Request) {
  return handleWorkbenchMcp(request);
}
