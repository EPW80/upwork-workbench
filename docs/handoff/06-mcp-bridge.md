# Local MCP bridge

The bridge is a TypeScript MCP server in front of the existing Upwork client session. It uses `@modelcontextprotocol/server` v2: `McpServer`, `registerTool`, `registerResource`, `registerPrompt`, `serveStdio`, and `createMcpHandler`.

Server name: `upwork-workbench-bridge`.

## Transports

| Transport | How | When |
| --- | --- | --- |
| Streamable HTTP | `/api/mcp` on the desk port | Desk is running |
| stdio | `npm run mcp` or `npx tsx mcp/stdio.ts` | Host launches a child process |

stdio logs to stderr. stdout is the JSON-RPC channel.

## Tools

| Tool | Writes? | Notes |
| --- | --- | --- |
| `workbench_status` | No | Connection, account, drafting flags, upstream URL |
| `get_dashboard` | No | Needs a signed-in session |
| `search_jobs` | No | `query`, `mode`, `cursor` |
| `get_job` | No | `jobId` |
| `list_saved_jobs` | No | |
| `get_profile` | No | |
| `list_proposals` | No | Optional `cursor` from `next_cursor` |
| `list_invitations` | No | Optional `cursor` from `next_cursor` |
| `list_offers` | No | Optional integer `page` from `next_page`. Accepting an offer stays on the desk |
| `list_contracts` | No | Uses upstream `search` for discovery |
| `list_milestones` | No | `contractId`. Submitting a milestone stays on the desk |
| `get_messages` | No | `roomId`. Sending a message stays on the desk |
| `prepare_proposal` | No | Job, profile, invitations, proposals |
| `draft_cover_letter` | No | Needs a model key. Never submits |
| `save_job` | Yes | `confirmed` must be true |
| `preview_proposal` | Yes | `confirmed` must be true. Does not spend Connects until confirm |
| `confirm_proposal` | Yes | `previewId`, `type`, `confirmed`. Must match the in-memory ledger |

Offer, milestone, and message writes stay on the desk HTTP API. The desk and HTTP bridge share preview reservations. The stdio process has an independent ledger. Confirm a preview through the same process that created it.

After uncertain delivery, stop and check Upwork. Only if the user verifies that a replacement is needed may the host pass `replacementVerified: true` to `preview_proposal`. Always obtain fresh human approval.

## Resources

| URI | Contents |
| --- | --- |
| `workbench://about` | Bridge role, upstream, transports |
| `workbench://safety` | Token, search, draft, and confirm rules |

## Prompt

| Name | Args | Intent |
| --- | --- | --- |
| `draft-proposal` | `jobId` | Tell the host model to call `prepare_proposal` and return a letter. Do not preview or confirm |

## Host loop

```text
user prompt
  -> host model
    -> bridge tool call
      -> Upwork MCP
      -> tool result
    -> host model
  -> reply
```

The model decides when to call a tool. The bridge decides how the call reaches the signed-in Upwork session.

## Probe

With the desk on port 3001:

```bash
curl -s http://127.0.0.1:3001/api/mcp \
  -H "content-type: application/json" \
  -H "accept: application/json, text/event-stream" \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2025-11-25\",\"capabilities\":{},\"clientInfo\":{\"name\":\"probe\",\"version\":\"0.0.1\"}}}"
```

A public `Host` header must return `403`.
