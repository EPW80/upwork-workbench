# Security

## Trust boundary

The browser never receives Upwork tokens or model keys. Those stay in the Node process, `.data/`, or `.env.local`.

## OAuth

- Authorization code + PKCE.
- Dynamic client registration. No static Upwork API key.
- `state` is created per sign-in and checked on callback.
- Redirect URI is always `http://127.0.0.1:<port>/api/oauth/callback`.
- Issuer mismatch fails closed.

Do not change the callback to a public hostname without a new Upwork allowlist plan.

## Vault

`lib/mcp/vault.ts` stores client registration, tokens, discovery, OAuth state, and the selected account in `.data/vault.bin`, encrypted with AES-256-GCM. The key is `.data/vault.key`.

Disconnect writes an empty vault. Deleting `.data/` also signs the machine out.

The vault path uses `process.cwd()`. The stdio entry changes cwd to the repo root before importing the bridge.

## Confirm gates

`requireConfirmation()` accepts only boolean `true`.

Proposal confirm also requires a matching pending preview in `PreviewLedger`. A wrong id or type fails. The ledger is memory-only.

Bridge writes use the same gates. A host model can still pass `confirmed: true`. The host user must approve the tool call. Do not add auto-confirm.

## Loopback MCP

`/api/mcp` accepts only loopback `Host` values: `127.0.0.1`, `localhost`, `::1`. A present `Origin` must also be loopback.

The desk scripts bind `127.0.0.1`. Keep that bind if you change start commands.

## Model keys

`ANTHROPIC_API_KEY` and `OPENAI_API_KEY` are server-only. The session API reports only whether a key exists.

Draft prompts include job and profile JSON. Do not log those prompts in shared environments.

## Upwork terms

Follow the [Upwork API & MCP Terms of Use](https://www.upwork.com/legal). Do not bulk-scrape, poll tightly, or keep MCP output longer than the terms allow. Cache TTL is 15 minutes. Hard max age is 24 hours.

## Hosting

Do not put this app on ECS, Lambda, EC2, or any public URL. The vault would be reachable with the signed-in session, and the OAuth callback would leave the loopback allowlist this desk uses.

A later MCP server that does **not** hold Upwork OAuth tokens is a different project. That server would still need auth, TLS, a private network, and secrets outside the image.
