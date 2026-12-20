# Upwork MCP Workbench

Local freelancer desk for [Upwork's official MCP server](https://www.upwork.com/ai/mcp).

This app is an MCP **client**. It signs in with OAuth 2.1, then uses `https://mcp.upwork.com/mcp` to search jobs, inspect Connects, draft proposals, and manage invitations, offers, contracts, milestones, and messages.

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The dev server binds to loopback only. If port 3000 is already in use, set `PORT=3001` and run `npm run dev`, then open that URL. The OAuth callback follows the port the server is actually using.

1. Click **Connect Upwork**.
2. Approve access in the Upwork browser window.
3. Choose a freelancer or agency account if more than one is returned.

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
- `npm run typecheck` — TypeScript
- `npm test` — OAuth state and preview-confirm gates
- `npm run build` — production build
