# File map

## App shell

| Path | Role |
| --- | --- |
| `app/layout.tsx` | Fonts, metadata, global CSS |
| `app/page.tsx` | Server load of session, dashboard, jobs |
| `app/globals.css` | Desk layout and tokens |
| `components/Workbench.tsx` | Coordinates account, desk and approval state |
| `components/views/`, `components/shared/`, `components/hooks/` | Structured fields, reusable controls and view state |
| `lib/ui-jobs.ts` | Normalize job lists; read job id, title, and search cursor from search rows or nested `find_jobs` get results |
| `lib/config.ts` | Upwork URL, loopback host, port, cache TTL, upstream/model timeouts |
| `lib/errors.ts` | Typed errors and their HTTP status mapping |
| `lib/http.ts` | JSON success and error helpers with `no-store` |
| `lib/request.ts` | Safe JSON request body reader |
| `lib/validation.ts` | Zod schemas for desk requests |
| `lib/json.ts` | Loose payload readers |
| `lib/api-session.ts` | Safe session restore plus drafting flags |
| `proxy.ts` | Loopback `Host`/`Origin` guard for every `/api/*` route (Next 16 Proxy) |
| `app/error.tsx` | Client error boundary |

## Upwork MCP client

| Path | Role |
| --- | --- |
| `lib/mcp/session.ts` | Connect, OAuth, compact mode, `callUpwork` |
| `lib/mcp/envelope.ts` | Build the `{ name, arguments }` sent to Upwork in full and compact mode |
| `lib/mcp/oauth-provider.ts` | MCP OAuth provider and token rotation |
| `lib/mcp/bridge-tools.ts` | Read-only work tools |
| `lib/mcp/vault.ts` | AES-256-GCM vault in `.data/` |
| `lib/mcp/parse.ts` | Tool result, accounts, preview fields |
| `lib/mcp/upwork.ts` | Freelancer operations used by the desk and bridge |
| `lib/mcp/cache.ts` | Short in-memory cache |

## Local MCP bridge

| Path | Role |
| --- | --- |
| `lib/mcp/bridge-server.ts` | Tools, resources, prompt |
| `lib/mcp/bridge-http.ts` | `createMcpHandler` plus loopback guard |
| `app/api/mcp/route.ts` | Streamable HTTP endpoint |
| `mcp/stdio.ts` | stdio entry. Changes cwd to the repo root |

## Drafting

| Path | Role |
| --- | --- |
| `lib/ai/draft-prompt.ts` | Prompt text, provider choice, fence strip |
| `lib/ai/draft.ts` | Anthropic and OpenAI HTTP calls |
| `app/api/proposals/draft/route.ts` | Desk draft endpoint |

## HTTP routes

| Path | Role |
| --- | --- |
| `app/api/session/route.ts` | Session status, disconnect |
| `app/api/oauth/start/route.ts` | Start or resume sign-in |
| `app/api/oauth/callback/route.ts` | Finish OAuth |
| `app/api/account/route.ts` | List and select account |
| `app/api/dashboard/route.ts` | Dashboard |
| `app/api/jobs/route.ts` | Search, detail, save |
| `app/api/proposals/route.ts` | List, prepare, preview, confirm |
| `app/api/work/route.ts` | Invitations, offers, contracts, milestones, messages |
| `app/api/profile/route.ts` | Profile bundle |

## Safety and tests

| Path | Role |
| --- | --- |
| `lib/security/oauth-state.ts` | OAuth state create and compare |
| `lib/security/confirm-gate.ts` | Confirmation and preview ledger |
| `lib/security/loopback.ts` | Host and Origin guard used by `proxy.ts` and `/api/mcp` |
| `tests/oauth-state.test.ts` | State mismatch |
| `tests/confirm-gate.test.ts` | Confirm gates, preview retention |
| `tests/draft.test.ts` | Draft prompt and provider choice |
| `tests/draft-flow.test.ts` | Two-call draft context and model error handling |
| `tests/loopback.test.ts` | Loopback host parsing, Host/Origin rejection |
| `tests/envelope.test.ts` | Tool call envelopes and namespaced tool names |
| `tests/ui-jobs.test.ts` | Job id and title from flat and nested payloads |
| `tests/parse.test.ts` | Preview and finalize parsing, search cursor |
| `tests/cache.test.ts` | Cache TTL, keys, sweep |
| `tests/errors.test.ts` | HTTP status mapping and JSON body reader |
| `tests/upwork.test.ts` | Account-scoped cache, preview lifecycle, write validation, profile resilience |
| `tests/session.test.ts` | Session recovery, retry rules, rate limits, auth failures |
| `tests/vault.test.ts` | Vault round-trip, permissions, concurrency and damage handling |
| `tests/validation.test.ts` | Runtime validation and confirmation requirements |
| `playwright.config.ts`, `e2e/` | Chromium, production server harness, simulated Upwork and HTTP checks |
| `scripts/smoke.mjs` | Read-only smoke check (`npm run smoke`) |

## Config

| Path | Role |
| --- | --- |
| `package.json` | Scripts and dependencies |
| `next.config.ts` | Cache Components, MCP externals |
| `tsconfig.json` | `@/*` paths, Node types |
| `vitest.config.mts` | Node tests, `@/*` alias |
| `.env.example` | Optional model key names |
| `.gitignore` | Ignores `.data/`, `.env*`, `personal/`, build output |
