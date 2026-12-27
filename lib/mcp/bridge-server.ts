import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { APP_NAME, APP_VERSION, UPWORK_MCP_URL } from "@/lib/config";
import { draftCoverLetter, draftingAvailability } from "@/lib/ai/draft";
import { registerWorkReadTools } from "@/lib/mcp/bridge-tools";
import {
  confirmPendingPreview,
  getDashboard,
  getJob,
  getProfileBundle,
  getSavedJobs,
  listInvitations,
  listProposals,
  prepareProposal,
  previewProposal,
  saveJob,
  searchJobs,
} from "@/lib/mcp/upwork";
import { ensureAccounts } from "@/lib/mcp/upwork";
import { sessionStatus } from "@/lib/mcp/session";
import { FIXED_PRICE_DURATIONS, PAYMENT_MODES } from "@/lib/proposal-terms";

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

export function createWorkbenchServer(): McpServer {
  const server = new McpServer({
    name: `${APP_NAME}-bridge`,
    version: APP_VERSION,
  });

  server.registerTool(
    "workbench_status",
    {
      description:
        "Report whether the local workbench is signed in to Upwork MCP, which account is selected, and whether Claude or OpenAI drafting is configured.",
    },
    async () =>
      runTool(async () => {
        try {
          return {
            ...(await ensureAccounts()),
            drafting: draftingAvailability(),
            upstream: UPWORK_MCP_URL,
          };
        } catch (error) {
          return {
            ...(await sessionStatus()),
            drafting: draftingAvailability(),
            upstream: UPWORK_MCP_URL,
            error:
              error instanceof Error
                ? error.message
                : "Could not restore the Upwork session.",
          };
        }
      }),
  );

  server.registerTool(
    "get_dashboard",
    {
      description:
        "Load the signed-in freelancer dashboard, including Connects when Upwork returns them.",
    },
    async () => runTool(() => getDashboard()),
  );

  server.registerTool(
    "search_jobs",
    {
      description:
        "Search Upwork jobs through the official MCP server. Prefer a narrow query. Do not bulk-scrape.",
      inputSchema: z.object({
        query: z.string().optional().describe("Search text"),
        mode: z
          .enum(["smart_search", "search", "most_recent"])
          .optional()
          .describe("Upwork search mode"),
        cursor: z.string().optional().describe("Pagination cursor from a previous result"),
      }),
    },
    async ({ query, mode, cursor }) =>
      runTool(() => searchJobs({ query, mode, cursor })),
  );

  server.registerTool(
    "get_job",
    {
      description: "Load one Upwork job by id.",
      inputSchema: z.object({
        jobId: z.string().trim().min(1).describe("Upwork job id"),
      }),
    },
    async ({ jobId }) => runTool(() => getJob(jobId)),
  );

  server.registerTool(
    "list_saved_jobs",
    {
      description: "List jobs the freelancer has already saved.",
    },
    async () => runTool(() => getSavedJobs()),
  );

  server.registerTool(
    "get_profile",
    {
      description:
        "Load the selected freelancer or agency profile, highlights, and Connects balance.",
    },
    async () => runTool(() => getProfileBundle()),
  );

  server.registerTool(
    "list_proposals",
    {
      inputSchema: z.object({ cursor: z.string().min(1).optional() }),
      description: "List the freelancer's submitted proposals.",
    },
    async ({ cursor }) => runTool(() => listProposals(cursor)),
  );

  server.registerTool(
    "list_invitations",
    {
      inputSchema: z.object({ cursor: z.string().min(1).optional() }),
      description: "List open Upwork invitations.",
    },
    async ({ cursor }) => runTool(() => listInvitations(cursor)),
  );

  server.registerTool(
    "prepare_proposal",
    {
      description:
        "Gather one job, the freelancer profile, invitations, and existing proposals so a model can draft a letter. This does not submit anything.",
      inputSchema: z.object({
        jobId: z.string().trim().min(1).describe("Upwork job id"),
      }),
    },
    async ({ jobId }) => runTool(() => prepareProposal(jobId)),
  );

  server.registerTool(
    "draft_cover_letter",
    {
      description:
        "Ask Claude or OpenAI to draft a cover letter from the job and profile. The draft is returned for review and is never submitted.",
      inputSchema: z.object({
        jobId: z.string().trim().min(1).describe("Upwork job id"),
        provider: z
          .enum(["anthropic", "openai"])
          .optional()
          .describe("Model provider. Defaults to Claude when both keys exist."),
      }),
    },
    async ({ jobId, provider }) =>
      runTool(() => draftCoverLetter({ jobId, provider })),
  );

  server.registerTool(
    "save_job",
    {
      description:
        "Save a job. The host user must approve this write, and confirmed must be true.",
      inputSchema: z.object({
        jobId: z.string().trim().min(1).describe("Upwork job id"),
        confirmed: z
          .boolean()
          .describe("Must be true after the freelancer reviews the save."),
      }),
    },
    async ({ jobId, confirmed }) => runTool(() => saveJob(jobId, confirmed)),
  );

  server.registerTool(
    "preview_proposal",
    {
      description:
        "Create an Upwork proposal preview. This spends no Connects until confirm_proposal. confirmed must be true. A fixed-price job also needs estimatedDuration and paymentMode (plus milestones when paying by milestone); ask the freelancer for them. A fixed-price preview carries ask_user (Upwork's Dispute Assistance terms): show it to the freelancer and get their answer before confirm_proposal.",
      inputSchema: z.object({
        jobId: z.string().trim().min(1).describe("Upwork job id"),
        coverLetter: z.string().describe("Reviewed cover letter"),
        chargedAmount: z
          .number()
          .positive()
          .finite()
          .describe("Hourly rate, or the total price for a fixed-price job"),
        screeningAnswers: z
          .array(z.object({ question: z.string(), answer: z.string() }))
          .optional()
          .describe(
            "Answers to the job's screening questions, as returned by prepare_proposal",
          ),
        estimatedDuration: z
          .enum(FIXED_PRICE_DURATIONS)
          .optional()
          .describe("Fixed-price only: how long the project will take"),
        paymentMode: z
          .enum(PAYMENT_MODES)
          .optional()
          .describe(
            "Fixed-price only: by_project (whole amount on delivery) or by_milestone",
          ),
        milestones: z
          .array(
            z.object({
              description: z.string().describe("What is delivered, at most 200 characters"),
              amount: z.number().finite().describe("5 to 50000"),
              dueDate: z.string().optional().describe("YYYY-MM-DD"),
            }),
          )
          .optional()
          .describe(
            "With paymentMode by_milestone: the milestones, which must add up to chargedAmount",
          ),
        replacementVerified: z.boolean().optional().describe(
          "True only after checking Upwork following an uncertain submission",
        ),
        confirmed: z
          .boolean()
          .describe("Must be true after the freelancer reviews the draft."),
      }),
    },
    async ({
      jobId,
      coverLetter,
      chargedAmount,
      screeningAnswers,
      estimatedDuration,
      paymentMode,
      milestones,
      replacementVerified,
      confirmed,
    }) =>
      runTool(() =>
        previewProposal({
          jobId,
          coverLetter,
          chargedAmount,
          screeningAnswers,
          estimatedDuration,
          paymentMode,
          milestones,
          replacementVerified,
          confirmed,
        }),
      ),
  );

  server.registerTool(
    "confirm_proposal",
    {
      description:
        "Submit a previously created proposal preview. confirmed must be true, and the preview id must match.",
      inputSchema: z.object({
        previewId: z.string().trim().min(1).describe("Preview id returned by preview_proposal"),
        type: z.literal("proposal").describe("Preview type returned by preview_proposal"),
        confirmed: z
          .boolean()
          .describe("Must be true after the freelancer reviews the preview."),
      }),
    },
    async ({ previewId, type, confirmed }) =>
      runTool(() => confirmPendingPreview({ previewId, type, confirmed })),
  );

  server.registerResource(
    "about",
    "workbench://about",
    {
      title: "About this workbench bridge",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            {
              name: `${APP_NAME}-bridge`,
              role: "Local MCP server in front of Upwork's official MCP client session",
              upstream: UPWORK_MCP_URL,
              transports: ["stdio", "streamable-http"],
            },
            null,
            2,
          ),
        },
      ],
    }),
  );

  server.registerResource(
    "safety",
    "workbench://safety",
    {
      title: "Write and data rules",
      mimeType: "text/plain",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/plain",
          text: [
            "Tokens stay in the local .data vault.",
            "Search narrowly. Do not bulk-scrape Upwork.",
            "Drafts are not submissions.",
            "save_job, preview_proposal, and confirm_proposal require confirmed=true after a human review.",
            "Invitation, offer, milestone, and message writes stay on the workbench desk.",
            "Binding contract actions finish on upwork.com when Upwork returns a finalize_url.",
          ].join("\n"),
        },
      ],
    }),
  );

  server.registerPrompt(
    "draft-proposal",
    {
      title: "Draft proposal",
      description:
        "Ask the connected model to draft a cover letter from one Upwork job. Do not submit.",
      argsSchema: z.object({
        jobId: z.string().trim().min(1).describe("Upwork job id"),
      }),
    },
    ({ jobId }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Draft an Upwork cover letter for job ${jobId}.`,
              "Call prepare_proposal first and use only those facts.",
              "Do not invent results. Do not call preview_proposal or confirm_proposal.",
              "Return the letter for the freelancer to edit.",
            ].join(" "),
          },
        },
      ],
    }),
  );

  // Read-only work data for agents; writes stay on the desk.
  registerWorkReadTools(server);

  return server;
}
