# Architecture

## Processes

```text
Browser desk
  -> Next.js route handlers on 127.0.0.1
    -> lib/mcp/session.ts  (MCP client)
      -> https://mcp.upwork.com/mcp

Claude / Cursor / other host
  -> /api/mcp  or  mcp/stdio.ts
    -> lib/mcp/bridge-server.ts
      -> same session + vault
```

The desk and the HTTP bridge share one Node process and one in-memory Upwork session. The stdio bridge is a second process. It reads the same `.data/` vault and opens its own Upwork session.

## Sign-in flow

1. `POST /api/oauth/start` calls `startOAuth()`.
2. If the vault has tokens, the server reconnects.
3. Otherwise the MCP client hits Upwork, gets `UnauthorizedError`, and returns an authorization URL.
4. The desk stores state, PKCE verifier and start time together in the encrypted vault before redirecting to Upwork.
5. Upwork redirects to `/api/oauth/callback` with `code` and `state`.
6. `finishOAuth()` claims the matching flow once, checks its ten-minute lifetime, and calls `finishAuth()` on a fresh SDK transport. The SDK checks the issuer before exchanging the code. The desk reconnects with the resulting tokens.
7. The desk loads accounts. Only `TALENT` and `FL_AGENCY` can be selected.

OAuth uses PKCE, dynamic client registration, and `application_type: "native"`. See `lib/mcp/oauth-provider.ts`.

## Compact mode

After connect, the client lists tools. If both `execute_tool` and `search_tools` exist, the session is in compact mode. Otherwise it tries `set_tool_mode` with a few documented mode names.

In compact mode, `callUpwork()` wraps most calls:

```text
execute_tool {
  tool_name,
  action,
  org_uid,
  role,
  params
}
```

`list_accounts`, `get_tool_help`, `search_tools`, and `execute_tool` stay unwrapped.

In full mode, action tools take `{ action, org_uid, params: { ... } }`. The server silently ignores arguments left at the top level, so `find_jobs` with `action: "get"` fails with "id is required" if `id` is not inside `params`. Tool names are matched bare or with Upwork's namespace prefix, such as `upwork__list_accounts`.

Both envelopes are built by `buildToolCall()` in `lib/mcp/envelope.ts`, which has no session or vault imports so `tests/envelope.test.ts` can cover it. If Upwork changes argument names in either mode, start there.

## Desk data flow

`app/page.tsx` loads session, dashboard, and jobs on the server inside `Suspense`. `components/Workbench.tsx` is the client UI. Later views call `/api/*`.

The loader awaits `connection()` before opening MCP so a speculative prerender cannot leave a cancelled transport in shared state. It passes the first search cursor to the client. Additional pages use the last submitted search and discard duplicate IDs.

Changing accounts invalidates outstanding UI requests and clears selections, drafts and approvals. Each desk write includes the expected account ID. The server checks the account before dispatch.

### Proposal submission

1. `manage_proposals` create returns a preview.
2. The ledger records a pending ID, account, target and type. Desk and HTTP bridge routes share the same map.
3. Confirm reserves the entry synchronously as `confirming`. Concurrent or repeated attempts fail with a conflict.
4. Success marks the entry `confirmed`. An explicit rejection or failure before dispatch restores `pending`. A lost response after dispatch marks it `unknown` and blocks reuse.
5. Check Upwork before requesting a replacement for the same target. The replacement must have a new preview ID.

Disconnect, account changes and process restarts clear the ledger. Always check the previous outcome before starting over.

## Cache

`lib/mcp/cache.ts` keeps dashboard and profile results in memory on `globalThis`, keyed by the selected account's `orgUid` plus the read name. TTL is 15 minutes. Writes, account switches, disconnect and session resets invalidate the cache. Late reads cannot refill the invalidated cache.

## Session recovery

`lib/mcp/session.ts` shares one cold connection attempt, sets a 20-second timeout on the handshake, tool discovery and tool calls, and rejects late connection results after disconnect. Transport failures invalidate the session and cache. Only read-only tools retry once on a fresh session. Unauthorized responses become `401` and drop the live session so the desk returns to the sign-in card. `lib/errors.ts` maps typed errors to HTTP statuses (`400`, `401`, `409`, `429`, `502`).

## Model drafting

`POST /api/proposals/draft` and the bridge tool `draft_cover_letter` call `getDraftContext()` (the job plus one profile read), then Anthropic or OpenAI over HTTPS with a 30s timeout. The prompt forbids invented claims. The result fills the cover letter field only.

## Next.js notes

This app uses Next.js 16.5.3 with Cache Components and partial prefetching. `app/page.tsx` must keep vault and session reads inside `Suspense`. `proxy.ts` (Next 16's renamed Middleware) applies the loopback `Host`/`Origin` guard to every `/api/*` route. MCP packages are listed in `serverExternalPackages`. Read `node_modules/next/dist/docs/` before changing routing or caching. `AGENTS.md` is regenerated by `next dev`.
