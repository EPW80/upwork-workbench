# Upwork MCP Workbench

Local freelancer desk for [Upwork's official MCP server](https://www.upwork.com/ai/mcp).

Receiving developers should start at [HANDOFF.md](HANDOFF.md).

This app is an MCP **client** of `https://mcp.upwork.com/mcp`. It signs in with OAuth 2.1, then searches jobs, inspects Connects, drafts proposals, and manages invitations, offers, contracts, milestones, and messages.

It also runs a local MCP **bridge** so Claude Desktop, Cursor, or another host can call the same signed-in session. The bridge is TypeScript, using the current `@modelcontextprotocol/server` SDK. It is not a second Upwork implementation.

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The dev server binds to loopback only. If port 3000 is already in use, set `PORT=3001` and run `npm run dev`, then open that URL. The OAuth callback follows the port the server is actually using.

1. Click **Connect Upwork**.
2. Approve access in the Upwork browser window.
3. Choose a freelancer or agency account if more than one is returned.

## Local MCP bridge

The desk must be signed in before bridge tools can read Upwork.

**Streamable HTTP**, while the desk is running:

```text
http://127.0.0.1:3000/api/mcp
```

Use the same port as the desk. The endpoint rejects non-loopback `Host` and `Origin` headers.

**stdio**, for hosts that launch a local process:

```bash
npm run mcp
```

Claude Desktop example:

```json
{
  "mcpServers": {
    "upwork-workbench": {
      "command": "npx",
      "args": ["tsx", "mcp/stdio.ts"],
      "cwd": "/absolute/path/to/upwork-workbench"
    }
  }
}
```

On Windows, `cwd` can use forward slashes. The stdio process reads the same `.data/` vault as the desk. Both processes serialize vault writes behind a lockfile, but prefer the HTTP endpoint while the desk is open so both do not refresh the same Upwork tokens at once.

The bridge exposes 17 tools. Agents can search jobs, load a profile, prepare a proposal, draft a letter, and read offers, contracts, milestones and room messages. `save_job`, `preview_proposal`, and `confirm_proposal` require `confirmed: true` after a human review. Offer, milestone, and message writes stay on the desk.

## Model drafting

MCP stays model-agnostic. The desk can ask Claude or OpenAI to draft a cover letter from the job and profile returned by Upwork MCP:

1. The model receives the job and profile.
2. It returns letter text only.
3. You edit the letter.
4. Upwork still requires a preview and a second confirmation before submit.

Copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY` and/or `OPENAI_API_KEY`. Keys stay on the server. A draft never submits a proposal.

The connected host can do the same loop itself: user prompt → model → bridge tool call → Upwork MCP → result → model → reply.

## Hosting

Keep this app on loopback. Upwork OAuth callbacks and the local token vault are built for `127.0.0.1`. A public ECS, Lambda, or EC2 deploy would expose the signed-in session and break the callback allowlist this desk relies on.

If you later host a different MCP server that does not hold Upwork OAuth tokens:

| Scenario | Fit |
| --- | --- |
| Local desk or Claude Desktop | stdio or loopback Streamable HTTP |
| One machine on a private network | process manager plus TLS in front |
| Shared production service | container platform, private network, auth in front of HTTP |
| Low, bursty traffic | a function host in front of an HTTP MCP handler |

Any hosted HTTP MCP server still needs authentication, TLS, a private network, and secrets kept out of the image.

## Reviewing writes

Switching accounts clears the desk and its approvals. Review the selected job, message recipient, or individual milestone again after editing. Desk API clients must send the selected account’s `orgUid` as `accountId` with every Upwork write.

**If a submission needs verification**, check Upwork for the original action. If it succeeded, stop. If you verified that it did not complete, acknowledge the check and create a fresh preview. Never repeat an uncertain confirmation. A definitive rejection allows another manual review of the pending preview.

## Safety

- Dashboard and profile reads are cached in memory for 15 minutes per selected account, and cleared on writes, account switches, and disconnect. The Refresh button re-fetches the dashboard without the cache.
- Tokens stay in the local `.data/` vault and are never sent to the browser. Separate local locks serialize vault updates and token rotation across the desk and the stdio bridge.
- Proposal, invitation, offer, milestone, message, and save-job writes require an explicit confirmation.
- Proposal submit needs a preview first, then a second confirmation.
- Binding money or contract acceptance finishes on upwork.com when Upwork returns a `finalize_url`.
- A sign-in in progress survives a desk restart for ten minutes. Restart the desk on the same port with the same vault. An expired flow needs a fresh sign-in.
- The desk retries a throttled read once after a wait of up to 60 seconds. Longer waits, repeated throttling and writes require manual retry.
- Use **Load more** for proposals, invitations and offers when Upwork provides another page. Expand **Raw data** to inspect the original response.
- Every local API route rejects non-loopback `Host` and `Origin` headers through `proxy.ts`.

## Terms

Use of this app is subject to the [Upwork API & MCP Terms of Use](https://www.upwork.com/legal) and Upwork's other applicable terms. Do not bulk-scrape the marketplace, poll on a tight schedule, or keep MCP outputs longer than the terms allow.

## Scripts

- `npm run dev` — local desk on `127.0.0.1:3000`
- `npm run mcp` — stdio MCP bridge
- `npm run typecheck` — TypeScript
- `npm test` — OAuth, confirm, envelope, cache, session recovery, vault, draft, and loopback gates
- `npm run test:e2e` — run after `npm run build` and `npx playwright install chromium`. Uses a temporary vault and a local MCP fixture.
- `npm run smoke` — read-only check against a running desk (no writes)
- `npm run build` — production build
