import http from "node:http";

type Scenario = "ok" | "reject-once" | "disconnect-once";
const tools = [
  "list_accounts",
  "find_jobs",
  "find_saved_jobs",
  "get_freelancer_dashboard",
  "get_profile",
  "get_agency",
  "get_freelancer_financials",
  "list_freelancer_proposals",
  "list_offers",
  "list_contracts",
  "list_milestones",
  "get_messages",
  "save_job",
  "manage_proposals",
  "respond_to_offer",
  "submit_milestones",
  "send_message",
  "confirm_preview",
];

export function createFakeUpwork(port: number) {
  let scenario: Scenario = "ok";
  let limitedReads = 0;
  let jobReads = 0;
  let previewNumber = 0;
  let lastPreviewId = "";
  let confirmCalls = 0;
  let delayConfirm = false;

  const server = http.createServer((request, response) => {
    void (async () => {
      if (request.url === "/__control" && request.method === "POST") {
        const body = (await readBody(request)) as {
          action?: string;
          limitedReads?: number;
          confirmation?: Scenario;
          delayConfirm?: boolean;
        };
        if (body.action === "reset") {
          scenario = "ok";
          limitedReads = 0;
          confirmCalls = 0;
          delayConfirm = false;
        } else {
          if (body.limitedReads) { limitedReads = body.limitedReads; jobReads = 0; }
          if (body.confirmation) scenario = body.confirmation;
          delayConfirm = body.delayConfirm ?? delayConfirm;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ ok: true }));
        return;
      }
      if (request.method === "GET" && request.url === "/__stats") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ confirmCalls, lastPreviewId, jobReads }));
        return;
      }
      if (request.method !== "POST") {
        response.writeHead(405).end();
        return;
      }
      const requestBody = (await readBody(request)) as {
        id?: string | number;
        method?: string;
        params?: {
          protocolVersion?: string;
          name?: string;
          arguments?: {
            action?: string;
            org_uid?: string;
            params?: Record<string, unknown>;
            [key: string]: unknown;
          };
        };
      };
      if (requestBody.method?.startsWith("notifications/")) {
        response.writeHead(202).end();
        return;
      }
      if (requestBody.method === "initialize") {
        return rpc(response, requestBody.id, {
          protocolVersion: requestBody.params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "local-upwork-test-double", version: "1.0.0" },
        });
      }
      if (requestBody.method === "tools/list") {
        return rpc(response, requestBody.id, {
          tools: tools.map((name) => ({
            name: `upwork__${name}`,
            description: `Local double for ${name}`,
            inputSchema: { type: "object", properties: {} },
          })),
        });
      }
      // Reply to the SDK discovery probe so it can negotiate the legacy handshake.
      if (requestBody.method !== "tools/call") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: requestBody.id,
            error: { code: -32601, message: "Method not found" },
          }),
        );
        return;
      }

      const name = requestBody.params?.name?.replace("upwork__", "") ?? "";
      const args = requestBody.params?.arguments ?? {};
      const values = { ...args, ...(args.params ?? {}) };
      const account = args.org_uid ?? "org_a";
      let data: Record<string, unknown> = {};

      if ((name === "list_contracts" && values.action !== "search") ||
          (name === "get_messages" && values.action !== (values.room_id ? "list_messages" : "list_rooms"))) {
        return rpcTool(response, requestBody.id, { error_code: "invalid_action" }, true);
      }
      if (name === "list_accounts") {
        data = {
          accounts: [
            { org_uid: "org_a", role: "TALENT", name: "Account A" },
            { org_uid: "org_b", role: "TALENT", name: "Account B" },
          ],
        };
      } else if (name === "find_jobs") {
        jobReads++;
        if (limitedReads > 0) {
          limitedReads--;
          response.writeHead(429, { "retry-after": "1" }).end();
          return;
        }
        if (values.action === "get") {
          data = {
            id: values.id ?? values.job_id,
            title: "Detailed local job",
            description: "Local test job details",
          };
        } else if (values.cursor) {
          data = {
            jobs: [
              { id: "job_a_1", title: "A duplicate job" },
              {
                id: `job_${account}_2`,
                title: `${account === "org_a" ? "A" : "B"} second job`,
              },
            ],
          };
        } else {
          data = {
            next_cursor: "page_2",
            jobs: [
              {
                id: "job_a_1",
                title:
                  account === "org_a"
                    ? "A duplicate job"
                    : "B duplicate-shaped job",
              },
              {
                id: `job_${account}_1`,
                title: `${account === "org_a" ? "A" : "B"} first job`,
              },
            ],
          };
        }
      } else if (name === "get_freelancer_dashboard") {
        data = { data: { connects: { balance: account === "org_a" ? 12 : 34 } } };
      } else if (name === "get_messages") {
        data = values.room_id
          ? {
              messages: [
                {
                  id: "history_1",
                  room_id: values.room_id,
                  text: `History for ${values.room_id}`,
                },
              ],
            }
          : {
              rooms: [
                { room_id: "room_1", title: "Room one" },
                { room_id: "room_2", title: "Room two" },
              ],
            };
      } else if (name === "get_profile") {
        data = { data: {
          personalData: { firstName: "Local", lastName: "Freelancer", title: "Engineer",
            description: "Local portfolio", chargeRate: { displayValue: "$55/hr" } },
          skills: [{ prettyName: "TypeScript" }],
        } };
      } else if (name === "list_freelancer_proposals" && values.action === "list") {
        data = values.cursor === "p+2" ? {
          proposals: [{ id: "p1", title: "Repeated proposal" }, { id: "p2", title: "Second proposal" }],
        } : { next_cursor: "p+2", data: { vendorProposals: { edges: [{ node: {
          id: "p1", marketplaceJobPosting: { content: { title: "Local proposal" } },
          status: { status_label: "Submitted" }, terms: { chargeRate: { displayValue: "$25/hr" } },
        } }] } } };
      } else if (name === "list_offers") {
        data = values.page === 2 ? {
          offers: [{ id: "offer_1", title: "Repeated offer" }, { id: "offer_2", title: "Second offer" }],
        } : { next_page: 2, data: { offersByAttribute: {
          offers: [{ offer_id: "offer_1", title: "Local offer" }],
        } } };
      } else if (
        name === "list_freelancer_proposals" &&
        values.action === "invitations"
      ) {
        data = values.cursor === "i2" ? {
          invitations: [{ id: "invite_1", title: "Repeated invitation" }, { id: "invite_2", title: "Second invitation" }],
        } : { data: {
          pageInfo: { hasNextPage: true, endCursor: "i2" },
          invitations: [{ id: "invite_1", jobPosting: { title: "Local invitation" } }],
        } };
      } else if (name === "list_contracts") {
        data = {
          contracts: [{ contract_id: "contract_1", title: "Local contract" }],
        };
      } else if (name === "list_milestones") {
        data = {
          milestones: [
            { milestone_id: "mile_1", title: "Milestone one" },
            { milestone_id: "mile_2", title: "Milestone two" },
          ],
        };
      } else if (name === "manage_proposals" && values.action === "create") {
        previewNumber += 1;
        lastPreviewId = `preview_${previewNumber}`;
        data = {
          preview_id: lastPreviewId,
          type: "proposal",
          summary: {
            job: values.job_reference,
            letter: values.cover_letter,
            bid: values.charged_amount,
          },
        };
      } else if (
        ["manage_proposals", "respond_to_offer", "submit_milestones"].includes(
          name,
        )
      ) {
        const type =
          name === "respond_to_offer"
            ? "offer"
            : name === "submit_milestones"
              ? "milestone"
              : "invitation";
        lastPreviewId = `preview_${++previewNumber}`;
        data = { data: { preview: { id: lastPreviewId, type } } };
      } else if (name === "confirm_preview") {
        confirmCalls += 1;
        if (delayConfirm)
          await new Promise((resolve) => setTimeout(resolve, 250));
        if (scenario === "disconnect-once") {
          scenario = "ok";
          limitedReads = 0;
          response.destroy();
          return;
        }
        if (scenario === "reject-once") {
          scenario = "ok";
          limitedReads = 0;
          return rpcTool(
            response,
            requestBody.id,
            { error: "Definitive local rejection" },
            true,
          );
        }
        data = {
          submitted: true,
          finalize_url: "https://www.upwork.com/nx/proposals/",
        };
      } else if (name === "save_job" || name === "send_message") {
        data = {
          ok: true,
          finalize_url: `https://www.upwork.com/${name === "save_job" ? "saved" : "messages"}`,
        };
      } else {
        data = { items: [] };
      }
      rpcTool(response, requestBody.id, data, false);
    })().catch((error: unknown) => {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    });
  });

  return {
    listen: () =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", resolve);
      }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function readBody(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function rpc(
  response: http.ServerResponse,
  id: string | number | undefined,
  result: unknown,
) {
  response.writeHead(200, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
}

function rpcTool(
  response: http.ServerResponse,
  id: string | number | undefined,
  data: unknown,
  isError: boolean,
) {
  rpc(response, id, {
    structuredContent: data,
    ...(isError ? { isError: true } : {}),
    content: [{ type: "text", text: JSON.stringify(data) }],
  });
}
