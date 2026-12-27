import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import {
  getMessages,
  listContracts,
  listMilestones,
  listOffers,
} from "@/lib/mcp/upwork";

function textResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(error: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: error instanceof Error ? error.message : "Tool failed",
      },
    ],
    isError: true as const,
  };
}

async function runTool(work: () => Promise<unknown>) {
  try {
    return textResult(await work());
  } catch (error) {
    return errorResult(error);
  }
}

// Read-only views of the desk's work data. These reuse the Upwork service
// functions the desk HTTP API uses, so the selected-account boundary and the
// upstream error taxonomy apply unchanged. Writes (offer responses, milestone
// submissions, message sending) deliberately stay on the desk.
export function registerWorkReadTools(server: McpServer): void {
  server.registerTool(
    "list_offers",
    {
      inputSchema: z.object({ page: z.number().int().positive().optional() }),
      description:
        "List offers for the selected freelancer account. Read-only; accepting or declining an offer stays on the workbench desk.",
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ page }) => runTool(() => listOffers(page)),
  );

  server.registerTool(
    "list_contracts",
    {
      description: "List contracts for the selected freelancer account.",
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => runTool(() => listContracts()),
  );

  server.registerTool(
    "list_milestones",
    {
      description:
        "List milestones for one contract. Submitting a milestone stays on the workbench desk.",
      inputSchema: z.object({
        contractId: z
          .string()
          .trim()
          .min(1)
          .describe("Contract id whose milestones to list"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ contractId }) => runTool(() => listMilestones(contractId)),
  );

  server.registerTool(
    "get_messages",
    {
      description:
        "Read the message history of one room. Sending a message stays on the workbench desk.",
      inputSchema: z.object({
        roomId: z.string().trim().min(1).describe("Message room id to read"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ roomId }) => runTool(() => getMessages(roomId)),
  );
}
