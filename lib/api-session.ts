import { ensureAccounts } from "@/lib/mcp/upwork";
import { disconnect, sessionStatus, startOAuth } from "@/lib/mcp/session";
import { readVault } from "@/lib/mcp/vault";

export { disconnect, startOAuth };

export async function ensureAccountsSafe() {
  const vault = await readVault();
  if (!vault.tokens) {
    return sessionStatus();
  }
  try {
    return await ensureAccounts();
  } catch (error) {
    const status = await sessionStatus();
    return {
      ...status,
      error: error instanceof Error ? error.message : "Could not restore the Upwork session.",
    };
  }
}
