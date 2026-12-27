import { expect, test } from "@playwright/test";
import { openDesk, prepareProposal, control } from "./helpers";

const paths = [
  "account",
  "dashboard",
  "jobs",
  "mcp",
  "oauth/callback",
  "oauth/start",
  "profile",
  "proposals",
  "proposals/draft",
  "session",
  "work",
];

test("all APIs enforce the loopback boundary and callback exception", async ({
  request,
}) => {
  for (const route of paths) {
    for (const [key, value] of [
      ["Host", "example.com"],
      ["Origin", "https://example.com"],
    ]) {
      const res = await request.get("/api/" + route, {
        headers: { [key]: value },
        maxRedirects: 0,
      });
      expect(res.status(), route + " " + key).toBe(403);
      expect(res.headers()["cache-control"]).toContain("no-store");
    }
  }
  const headers = { Origin: "null" };
  expect((await request.get("/api/jobs", { headers })).status()).toBe(403);
  const callback = await request.get("/api/oauth/callback?state=fake", {
    headers,
    maxRedirects: 0,
  });
  expect(callback.status()).toBe(307);
  expect(callback.headers().location).toContain("auth_error=");
  expect(callback.headers()["cache-control"]).toContain("no-store");
});

test("invalid inputs, stale accounts and missing approvals fail before dispatch", async ({
  request,
}) => {
  for (const route of [
    "account",
    "jobs",
    "proposals",
    "proposals/draft",
    "work",
  ]) {
    for (const data of ["", "{", "null", "[]", "42"]) {
      const res = await request.post("/api/" + route, { data });
      expect(res.status()).toBe(400);
      expect(res.headers()["cache-control"]).toContain("no-store");
    }
  }
  const status = await (await request.get("/api/session")).json();
  const accountId = status.selectedAccount.orgUid;
  for (const [data, expected] of [
    [{ accountId, jobId: 42, confirmed: true }, 400],
    [{ accountId, jobId: "job" }, 409],
    [{ accountId: "stale", jobId: "job", confirmed: true }, 409],
  ] as const) {
    expect((await request.post("/api/jobs", { data })).status()).toBe(expected);
  }
});

test("desk and HTTP bridge share one reservation while streaming MCP responses", async ({
  page,
  request,
}) => {
  await openDesk(page, request);
  await prepareProposal(page);
  await control(request, { delayConfirm: true });
  const stats = async () =>
    (await request.get("http://127.0.0.1:3911/__stats")).json();
  const { lastPreviewId: previewId } = await stats();
  const args = { previewId, type: "proposal", confirmed: true };
  const desk = request.post("/api/proposals", {
    data: { ...args, intent: "confirm", accountId: "org_a" },
  });
  const bridge = request.post("/api/mcp", {
    headers: { accept: "application/json, text/event-stream" },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "confirm_proposal", arguments: args },
    },
  });
  const [res, stream] = await Promise.all([desk, bridge]);
  expect(stream.status()).toBe(200);
  expect(stream.headers()["cache-control"]).toContain("no-store");
  expect(stream.headers()["cache-control"]).toContain("no-transform");
  const line = (await stream.text())
    .split("\n")
    .find((line) => line.startsWith("data: "));
  const result = JSON.parse(line!.slice(6)).result;
  if (result.isError) {
    expect(result.content[0].text).toContain("already being confirmed");
    expect(res.status()).toBe(200);
  } else {
    expect(result.content[0].text).toContain("submitted");
    expect(res.status()).toBe(409);
  }
  expect((await stats()).confirmCalls).toBe(1);
});
