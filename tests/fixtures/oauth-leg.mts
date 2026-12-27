// One process per leg. Use the installed MCP SDK, a synthetic OAuth issuer
// and the same isolated loopback MCP server used by Playwright.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  startOAuth,
  finishOAuth,
  sessionStatus,
  disconnect,
} from "../../lib/mcp/session";
import { readVault, updateVault } from "../../lib/mcp/vault";
import { UPWORK_MCP_URL } from "../../lib/config";

assert.equal(UPWORK_MCP_URL, "http://127.0.0.1:3911/mcp");
assert.ok(process.env.WORKBENCH_DATA_DIR);
const issuer = "https://login.example.org";
const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  if (request.url === UPWORK_MCP_URL) {
    if (request.headers.get("authorization") === "Bearer local-test-token") {
      return network(request);
    }
    return new Response(null, {
      status: 401,
      headers: { "www-authenticate": "Bearer" },
    });
  }
  assert.equal(request.url, issuer + "/token");
  const body = new URLSearchParams(await request.text());
  assert.equal(body.get("code"), "local-code");
  const verifier = body.get("code_verifier");
  assert.ok(verifier);
  assert.equal(
    createHash("sha256").update(verifier).digest("base64url"),
    process.argv[4],
  );
  return Response.json({
    access_token: "local-test-token",
    token_type: "Bearer",
  });
};

if (process.argv[2] === "start") {
  await updateVault((v) => {
    v.clients[issuer] = { client_id: "fixture", issuer };
    v.discovery = {
      authorizationServerUrl: issuer,
      resourceMetadata: {
        resource: UPWORK_MCP_URL,
        authorization_servers: [issuer],
      },
      authorizationServerMetadata: {
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      },
    };
  });
  const start = await startOAuth();
  assert.equal(start.connected, false);
  const params = new URL(start.authorizationUrl).searchParams;
  console.log(
    JSON.stringify([params.get("state"), params.get("code_challenge")]),
  );
} else {
  await finishOAuth(
    new URLSearchParams({
      state: process.argv[3],
      code: "local-code",
      iss: issuer,
    }),
  );
  assert.equal((await sessionStatus()).live, true);
  const stored = await readVault();
  assert.ok(!stored.oauthState && !stored.codeVerifier && !stored.pendingAuth);
  await disconnect(false);
}
