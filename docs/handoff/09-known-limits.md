# Known limits and next work

## Hard constraints

- Loopback only. Public hosting is out of scope for this OAuth desk.
- Live Upwork data needs a real freelancer login.
- Compact-mode argument shapes are inferred from current Upwork MCP behavior. Recheck `callUpwork()` if tools start failing after an Upwork change.
- Preview confirmation is per process. Restarting the desk or stdio bridge drops pending and uncertain entries. Check Upwork before creating replacements.
- Dashboard and profile caches are per process and live for 15 minutes per selected account. `GET /api/dashboard?refresh=1` bypasses the cache.
- The desk UI and HTTP API keep writes behind confirmation; the MCP bridge still accepts `confirmed: true` from a host and relies on host approval.
- A pending OAuth flow (state, PKCE verifier, timestamp) is stored in the encrypted vault and survives a desk restart, but only for ten minutes. Replayed, expired, and superseded callbacks are rejected.
- Rate-limited reads are retried once by the browser after the hinted delay (at most 60 seconds); longer waits and all writes need a human to retry. Upwork writes are never replayed automatically.
- Cover-letter drafting defaults to `claude-sonnet-5-6` and `gpt-5.4-mini` (overridable via `ANTHROPIC_MODEL` / `OPENAI_MODEL`) and retries one transient provider failure (429/5xx) with a bounded backoff. A provider delay above five seconds is returned to the user without an early retry.

- The desk and stdio bridge coordinate vault writes and token refresh with separate exclusive lockfiles on one local filesystem. Do not share the directory between machines.
- Proposals and invitations use cursor pagination. Offers use numbered pages. Load more appears only for a usable continuation. The fixture exercises multiple pages. Live lists may contain too few records to return a continuation.

## Gaps

- Live OAuth consent and write outcomes require manual verification. `npm run smoke` is read-only and stops before any write.
- Browser tests use a local MCP fixture. Live payloads and actual Upwork outcomes still require manual verification.
- Drafting uses raw Anthropic and OpenAI HTTP calls, not a shared AI SDK.
- Bridge writes stop at save, preview, and confirm. Other writes stay on the desk.
- Port selection depends on `PORT` being visible to `lib/config.ts`. If the callback port is wrong, sign-in fails.

## Safe next work

1. Add a desk panel for bridge URL and stdio status after sign-in.
2. Migrate drafting to a shared AI SDK.
3. Persist the preview ledger so restarts do not drop pending confirmations.

## Unsafe next work

- Binding `0.0.0.0`
- Storing tokens in the browser
- Auto-submitting proposals
- Bulk job scraping or long-term MCP archives
- Copying `.data/` or `.env.local` into the repo or a handoff zip

## Continuous verification

GitHub Actions (`.github/workflows/ci.yml`) runs on every push and pull request: `npm ci`, ESLint, `tsc --noEmit`, Vitest, a production build, and the Playwright fixture suite on Node 24. CI uses no live Upwork credentials and no model keys; failure traces upload as artifacts.
