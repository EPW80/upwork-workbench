import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

async function main() {
  const { serveStdio } = await import("@modelcontextprotocol/server/stdio");
  const { createWorkbenchServer } = await import("../lib/mcp/bridge-server");

  const handle = serveStdio(() => createWorkbenchServer());
  console.error("upwork-workbench MCP bridge is listening on stdio");

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      void handle.close();
    });
  }
}

void main();
