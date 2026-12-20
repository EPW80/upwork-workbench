import { draftingAvailability } from "@/lib/ai/draft";
import { ensureAccounts } from "@/lib/mcp/upwork";
import { disconnect, sessionStatus, startOAuth } from "@/lib/mcp/session";
import { readVault } from "@/lib/mcp/vault";

export { disconnect, startOAuth };

export async function ensureAccountsSafe() {
  const drafting = draftingAvailability();
  const vault = await readVault();
  if (!vault.tokens) {
    return { ...(await sessionStatus()), drafting };
  }
  try {
    return { ...(await ensureAccounts()), drafting };
  } catch (error) {
    const status = await sessionStatus();
    return {
      ...status,
      drafting,
      error: error instanceof Error ? error.message : "Could not restore the Upwork session.",
    };
  }
}
