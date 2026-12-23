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

On Windows, `cwd` can use forward slashes. The stdio process reads the same `.data/` vault as the desk. Prefer the HTTP endpoint while the desk is open so both do not refresh the same Upwork tokens at once.

Bridge tools can search jobs, load a profile, prepare a proposal, and draft a letter. `save_job`, `preview_proposal`, and `confirm_proposal` require `confirmed: true` after a human review. Offer, milestone, and message writes stay on the desk.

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

## Safety

- Tokens stay in the local `.data/` vault and are never sent to the browser.
- Proposal, invitation, offer, milestone, and message writes require an explicit confirmation.
- Proposal submit needs a preview first, then a second confirmation.
- Binding money or contract acceptance finishes on upwork.com when Upwork returns a `finalize_url`.
- MCP responses are cached in memory for less than 24 hours.

## Terms

Use of this app is subject to the [Upwork API & MCP Terms of Use](https://www.upwork.com/legal) and Upwork's other applicable terms. Do not bulk-scrape the marketplace, poll on a tight schedule, or keep MCP outputs longer than the terms allow.

## Scripts

- `npm run dev` — local desk on `127.0.0.1:3000`
- `npm run mcp` — stdio MCP bridge
- `npm run typecheck` — TypeScript
- `npm test` — OAuth, confirm, draft, and loopback gates
- `npm run build` — production build
