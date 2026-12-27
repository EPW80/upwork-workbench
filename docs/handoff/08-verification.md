# Verification

Run these from the repo root after `npm install`.

## Automated

```bash
npm run typecheck
npm test
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
git diff --check
```

Expected:

- Typecheck exits 0
- Vitest passes all unit and integration tests
- Playwright passes all Chromium and HTTP scenarios
- Lint exits 0
- Build lists `/api/mcp` and `/api/proposals/draft`

Current tests cover OAuth state, confirm gates and preview retention, draft prompt rules and the two-call draft flow, the loopback host/origin guard, tool call envelopes, job id/title/cursor parsing, preview extraction, account-scoped cache and TTLs, HTTP error mapping, JSON body parsing, vault atomicity and damage handling, and session recovery (retry reads once, never replay writes, surface rate limits and auth failures). They do not call live Upwork.

## Production browser suite

Run the build before `npm run test:e2e`. Leave loopback ports 3110 and 3911 free. Playwright launches the production desk with model keys disabled, an isolated temporary vault and a local MCP server. It exercises account switching, delayed responses, message and milestone reviews, pagination, draft edits, concurrent desk and bridge confirmations, rejection, uncertain delivery, finalization links and disconnect. It also checks HTTP 429 countdowns, manual writes, nested work records and account-scoped dashboard refresh. A stdio client discovers 17 tools and calls the four work reads. Two child processes start and finish one OAuth flow with a synthetic issuer and a real SDK exchange. No live authorization or model keys are required.

## Read-only smoke script

With the desk running (`npm run dev`):

```bash
npm run smoke
```

It calls `GET /api/proposals/draft`, `GET /api/session`, and (when signed in with a selected account) `GET /api/jobs?mode=smart_search`. It never writes to Upwork. Set `WORKBENCH_URL` or `PORT` if the desk is not on `127.0.0.1:3000`.

## Desk smoke test

1. `npm run dev`, or set `PORT` if 3000 is taken.
2. Open the loopback URL.
3. Confirm the signed-out card and **Connect Upwork**.
4. Click connect. Upwork login should open, and the callback host should be `127.0.0.1`.
5. After a real login, choose an account and confirm jobs load.
6. Open a job. Confirm Connects, client rating, cover letter, bid, preview checkbox, and confirm checkbox.
7. `GET /api/jobs` without a session should return `401`.

A fake callback redirects to `/?auth_error=...`. A callback whose state does not match the pending attempt is rejected; a pending sign-in older than ten minutes must be started again.

## Bridge smoke test

With the desk running:

1. Initialize `/api/mcp` as shown in [06-mcp-bridge.md](06-mcp-bridge.md).
2. Call `tools/list`. Expect `workbench_status` and the other bridge tools.
3. Call `workbench_status`. Signed out should report `connected: false`.
4. Call `preview_proposal` with `confirmed: false`. Expect an error result about confirmation.
5. Repeat initialize with `Host: example.com`. Expect `403`.
6. `npm run mcp` should print `upwork-workbench MCP bridge is listening on stdio` on stderr and answer `initialize` on stdout.

## Draft smoke test

```bash
curl -s http://127.0.0.1:3000/api/proposals/draft
```

Without keys, expect `{ "drafting": { "anthropic": false, "openai": false } }`.

`POST` without keys should fail with a message about adding a key. A real draft needs a signed-in session, a job id, and a key.

## What still needs a human

- Full Upwork login
- Live job payloads, which vary by account
- Proposal preview and Connects spend
- Offer, milestone, and message writes
- Claude or OpenAI draft quality
