# Desk HTTP API

All routes run on the loopback Next server and share one `Host`/`Origin` guard (`proxy.ts`): non-loopback `Host` values or a non-loopback `Origin` header return `403`. Errors return `{ "error": "..." }` with `Cache-Control: no-store`.

Invalid JSON, non-object bodies and invalid fields return `400`. Identifiers must be nonempty strings. Bids must be finite positive JSON numbers. Missing sign-in returns `401`. Missing approval, stale account or unavailable preview returns `409`. Rate limits return `429` with a `Retry-After` header and `retryAfterSeconds` in the JSON body when a positive duration is available. Upwork and transport failures return `502`. Unexpected and vault failures return `500`. The session endpoint reports restoration errors in its status body.

A dispatched write with an uncertain outcome returns `502` with `previewState: "unknown"` and a verification URL. A blocked preview retry returns `409`. Verify the action on Upwork before requesting a replacement with `replacementVerified: true`. The old preview ID stays blocked.

## Session and auth

| Method | Path | Body / query | Result |
| --- | --- | --- | --- |
| `GET` | `/api/session` | | Connection, accounts, selected account, drafting flags |
| `DELETE` | `/api/session` | | Disconnect and clear vault secrets |
| `POST` | `/api/oauth/start` | | `{ connected: true }` or `{ connected: false, authorizationUrl }` |
| `GET` | `/api/oauth/callback` | `code`, `state` | Redirect to `/?connected=1` or `/?auth_error=` |
| `GET` | `/api/account` | | Refresh accounts |
| `POST` | `/api/account` | `{ orgUid }` | Select `TALENT` or `FL_AGENCY` |

## Reads

| Method | Path | Query | Upwork tool |
| --- | --- | --- | --- |
| `GET` | `/api/dashboard` | | `get_freelancer_dashboard` `check` |
| `GET` | `/api/dashboard` | `refresh=1` | Same, bypassing the 15-minute cache |
| `GET` | `/api/jobs` | `mode`, `q`, `cursor` | `find_jobs` |
| `GET` | `/api/jobs` | `id` | `find_jobs` `get` |
| `GET` | `/api/jobs` | `saved=1` | `find_saved_jobs` `list` |
| `GET` | `/api/profile` | | `get_profile` or `get_agency`, financials |
| `GET` | `/api/proposals` | optional `cursor` | `list_freelancer_proposals` `list` |
| `GET` | `/api/proposals` | `job` | Prepare job, profile, invitations, proposals |
| `GET` | `/api/work` | `view=invitations\|offers\|contracts\|messages` | Invitations accept `cursor`, offers accept a positive integer `page`. Contract discovery uses `search` and room discovery uses `list_rooms` |
| `GET` | `/api/work` | `view=milestones&contractId=` | `list_milestones` |
| `GET` | `/api/work` | `view=messages&roomId=` | `get_messages` with `list_messages` |

Search modes: `smart_search` (default), `search`, `most_recent`.

## Writes

Every Upwork write requires `confirmed: true` and `accountId` equal to `GET /api/session`’s `selectedAccount.orgUid`. Drafting is a read. The optional `replacementVerified` flag applies only after human verification.

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| `POST` | `/api/jobs` | `{ accountId, jobId, confirmed }` | Save job |
| `POST` | `/api/proposals` | `{ accountId, intent: "preview", jobId, coverLetter, chargedAmount, screeningAnswers?, confirmed }` | Creates preview, stores ledger entry |
| `POST` | `/api/proposals` | `{ accountId, intent: "confirm", previewId, type, confirmed }` | Reserves the matching preview. Only a definitive rejection or failure before dispatch permits a manual retry. |
| `POST` | `/api/proposals/draft` | `{ jobId, provider? }` | Returns letter text. Does not write to Upwork. Missing job id or model key is `400` |
| `GET` | `/api/proposals/draft` | | `{ drafting: { anthropic, openai } }` |
| `POST` | `/api/work` | `{ accountId, intent: "invitation", invitationId, action, coverLetter?, chargedAmount?, confirmed }` | `accept_invitation` or `decline_invitation`; a supplied bid must be a positive number |
| `POST` | `/api/work` | `{ accountId, intent: "offer", offerId, action, confirmed }` | `accept`, `decline`, or `request_changes` only |
| `POST` | `/api/work` | `{ accountId, intent: "milestone", milestoneId, note?, confirmed }` | Submit milestone |
| `POST` | `/api/work` | `{ accountId, intent: "message", roomId, text, confirmed }` | Send message |

## Local MCP HTTP

| Method | Path | Notes |
| --- | --- | --- |
| `GET` `POST` `DELETE` | `/api/mcp` | Streamable HTTP MCP with `no-store, no-transform`. Loopback `Host` required. Non-loopback `Origin` is rejected |

See [06-mcp-bridge.md](06-mcp-bridge.md) for tools.
