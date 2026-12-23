# Verification

Run these from the repo root after `npm install`.

## Automated

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

Expected:

- Typecheck exits 0
- Vitest: 6 files, 24 tests
- Lint exits 0
- Build lists `/api/mcp` and `/api/proposals/draft`

Current tests cover OAuth state, confirm gates, draft prompt rules, the loopback guard, tool call envelopes, and job id and title parsing. They do not call live Upwork.

## Desk smoke test

1. `npm run dev`, or set `PORT` if 3000 is taken.
2. Open the loopback URL.
3. Confirm the signed-out card and **Connect Upwork**.
4. Click connect. Upwork login should open, and the callback host should be `127.0.0.1`.
5. After a real login, choose an account and confirm jobs load.
6. Open a job. Confirm Connects, client rating, cover letter, bid, preview checkbox, and confirm checkbox.
7. `GET /api/jobs` without a session should return `401`.

A fake callback with the wrong state should redirect to `/?auth_error=OAuth state mismatch`.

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
