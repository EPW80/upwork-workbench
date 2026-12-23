# Desk HTTP API

All routes run on the loopback Next server. Errors return `{ "error": "..." }`. Missing sign-in is `401`. Missing confirmation is `409`.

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
| `GET` | `/api/jobs` | `mode`, `q`, `cursor` | `find_jobs` |
| `GET` | `/api/jobs` | `id` | `find_jobs` `get` |
| `GET` | `/api/jobs` | `saved=1` | `find_saved_jobs` `list` |
| `GET` | `/api/profile` | | `get_profile` or `get_agency`, financials |
| `GET` | `/api/proposals` | | `list_freelancer_proposals` `list` |
| `GET` | `/api/proposals` | `job` | Prepare job, profile, invitations, proposals |
| `GET` | `/api/work` | `view=invitations\|offers\|contracts\|messages` | Matching list tools |
| `GET` | `/api/work` | `view=milestones&contractId=` | `list_milestones` |
| `GET` | `/api/work` | `view=messages&roomId=` | `get_messages` |

Search modes: `smart_search` (default), `search`, `most_recent`.

## Writes

Every write needs `"confirmed": true`.

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| `POST` | `/api/jobs` | `{ jobId, confirmed }` | Save job |
| `POST` | `/api/proposals` | `{ intent: "preview", jobId, coverLetter, chargedAmount, screeningAnswers?, confirmed }` | Creates preview, stores ledger entry |
| `POST` | `/api/proposals` | `{ intent: "confirm", previewId, type, confirmed }` | Submits matching preview |
| `POST` | `/api/proposals/draft` | `{ jobId, provider? }` | Returns letter text. Does not write to Upwork |
| `GET` | `/api/proposals/draft` | | `{ drafting: { anthropic, openai } }` |
| `POST` | `/api/work` | `{ intent: "invitation", invitationId, action, coverLetter?, chargedAmount?, confirmed }` | `accept_invitation` or `decline_invitation` |
| `POST` | `/api/work` | `{ intent: "offer", offerId, action, confirmed }` | `accept`, `decline`, `request_changes` |
| `POST` | `/api/work` | `{ intent: "milestone", milestoneId, note?, confirmed }` | Submit milestone |
| `POST` | `/api/work` | `{ intent: "message", roomId, text, confirmed }` | Send message |

## Local MCP HTTP

| Method | Path | Notes |
| --- | --- | --- |
| `GET` `POST` `DELETE` | `/api/mcp` | Streamable HTTP MCP. Loopback `Host` required. Non-loopback `Origin` is rejected |

See [06-mcp-bridge.md](06-mcp-bridge.md) for tools.
