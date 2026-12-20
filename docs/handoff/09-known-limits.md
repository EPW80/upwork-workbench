# Known limits and next work

## Hard constraints

- Loopback only. Public hosting is out of scope for this OAuth desk.
- Live Upwork data needs a real freelancer login.
- Compact-mode argument shapes are inferred from current Upwork MCP behavior. Recheck `callUpwork()` if tools start failing after an Upwork change.
- Preview confirmation is per process. Restarting the desk or stdio bridge drops pending previews.
- Dashboard cache is per process and short-lived.
- The desk and stdio bridge should not refresh the same vault at the same time.

## Gaps

- No end-to-end test against live Upwork.
- No browser test suite. UI checks are manual.
- Drafting uses raw Anthropic and OpenAI HTTP calls, not a shared AI SDK.
- Bridge writes stop at save, preview, and confirm. Other writes stay on the desk.
- `jsonError()` maps most failures to `500`, including a missing model key.
- `public/` still has untracked create-next-app SVGs. They are unused.
- Port selection depends on `PORT` being visible to `lib/config.ts`. If the callback port is wrong, sign-in fails.

## Safe next work

1. Add a live-session smoke script that stops before any write.
2. Return `400` for missing draft keys and missing job ids.
3. Share one Upwork session between the desk and stdio, or lock token refresh.
4. Surface `finalize_url` consistently in every write preview.
5. Add desk UI for bridge URL and stdio status after sign-in.
6. Remove unused `public/` SVGs or replace the favicon set on purpose.

## Unsafe next work

- Binding `0.0.0.0`
- Storing tokens in the browser
- Auto-submitting proposals
- Bulk job scraping or long-term MCP archives
- Copying `.data/` or `.env.local` into the repo or a handoff zip
