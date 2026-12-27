# Developer handoff

This repo is the Upwork MCP Workbench: a local Next.js desk and MCP bridge for Upwork's official server at `https://mcp.upwork.com/mcp`.

Start here, then read the package in order.

| Doc | What it covers |
| --- | --- |
| [docs/handoff/01-overview.md](docs/handoff/01-overview.md) | Scope, users, and what shipped |
| [docs/handoff/02-setup.md](docs/handoff/02-setup.md) | Install, run, env, and first sign-in |
| [docs/handoff/03-architecture.md](docs/handoff/03-architecture.md) | Process layout and request flow |
| [docs/handoff/04-file-map.md](docs/handoff/04-file-map.md) | Where each concern lives |
| [docs/handoff/05-http-api.md](docs/handoff/05-http-api.md) | Desk HTTP routes |
| [docs/handoff/06-mcp-bridge.md](docs/handoff/06-mcp-bridge.md) | Local MCP tools, resources, and prompts |
| [docs/handoff/07-security.md](docs/handoff/07-security.md) | OAuth, vault, confirm gates, loopback |
| [docs/handoff/08-verification.md](docs/handoff/08-verification.md) | Commands and expected results |
| [docs/handoff/09-known-limits.md](docs/handoff/09-known-limits.md) | Constraints and unfinished work |

Continuous verification runs on GitHub Actions on every push and pull request (lint, typecheck, unit tests, build, and the fixture browser suite).

The fixture suite runs the installed MCP client through a two-process OAuth sign-in and a stdio session. Both use temporary vaults. Only the separate smoke command uses your signed-in desk.

Proposals and invitations accept a cursor. Offers use a page number. The dashboard refreshes the selected account and reads the balance from `data.connects.balance`.

## Package contents

Included:

- Application source under `app/`, `components/`, `lib/`, and `mcp/`
- Unit and integration tests under `tests/`, production browser tests and the local MCP fixture under `e2e/`
- `.env.example`
- `README.md` for day-to-day use
- This handoff package

Excluded, and must stay local:

- `.data/` — encrypted OAuth vault and key
- `.env.local` and any real model keys
- `node_modules/`, `.next/`

## Receiving developer checklist

1. Clone `https://github.com/EPW80/upwork-workbench` and check out the default branch, `main`.
2. Follow [docs/handoff/02-setup.md](docs/handoff/02-setup.md).
3. Run the commands in [docs/handoff/08-verification.md](docs/handoff/08-verification.md).
4. Sign in with a real Upwork freelancer account before judging live jobs or proposals.
5. Read [docs/handoff/07-security.md](docs/handoff/07-security.md) before changing OAuth, writes, or hosting.

After an uncertain confirmation, verify the original action on Upwork before creating a replacement. The in-memory confirmation ledger is lost on restart.

Do not deploy this app to a public host. The OAuth callback and token vault are loopback-only.
