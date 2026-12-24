# Known limits and next work

## Hard constraints

- Loopback only. Public hosting is out of scope for this OAuth desk.
- Live Upwork data needs a real freelancer login.
- Compact-mode argument shapes are inferred from current Upwork MCP behavior. Recheck `callUpwork()` if tools start failing after an Upwork change.
- Preview confirmation is per process. Restarting the desk or stdio bridge drops pending and uncertain entries. Check Upwork before creating replacements.
- Dashboard and profile caches are per process and live for 15 minutes per selected account.
- The desk and stdio bridge should not refresh the same vault at the same time. Vault writes are atomic and serialized within one process, not across processes.
- The desk UI and HTTP API keep writes behind confirmation; the MCP bridge still accepts `confirmed: true` from a host and relies on host approval.

## Gaps

- No end-to-end test against live Upwork. `npm run smoke` is read-only and stops before any write.
- Browser tests use a local MCP fixture. Live payloads and actual Upwork outcomes still require manual verification.
- Drafting uses raw Anthropic and OpenAI HTTP calls, not a shared AI SDK.
- Bridge writes stop at save, preview, and confirm. Other writes stay on the desk.
- Pending OAuth state is in memory; restarting the desk between Connect and the callback requires starting sign-in again.
- Port selection depends on `PORT` being visible to `lib/config.ts`. If the callback port is wrong, sign-in fails.
- Long lists still render as raw JSON in the desk panel (proposals, invitations, offers, contracts, messages, profile).

## Safe next work

1. Lock or share token refresh so the desk and stdio bridge can share one vault session safely.
2. Persist pending OAuth (state + PKCE) so a server restart mid-sign-in can finish the callback.
3. Add a desk panel for bridge URL and stdio status after sign-in.
4. Add read-only bridge tools for offers, contracts, milestones, and messages.
5. Split `components/Workbench.tsx` into per-view components and render lists as cards instead of raw JSON.

## Unsafe next work

- Binding `0.0.0.0`
- Storing tokens in the browser
- Auto-submitting proposals
- Bulk job scraping or long-term MCP archives
- Copying `.data/` or `.env.local` into the repo or a handoff zip
