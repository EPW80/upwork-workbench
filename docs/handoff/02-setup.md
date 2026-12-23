# Setup

## Requirements

- Node.js 20 or newer
- npm
- A browser on the same machine
- An Upwork freelancer or agency login for live data

## Install

```bash
npm install
```

On Windows PowerShell, chain commands with `;`. `&&` is not valid in older PowerShell.

## Run the desk

```bash
npm run dev
```

The dev script binds `127.0.0.1`. Default port is 3000. If that port is taken:

```bash
# PowerShell
$env:PORT="3001"; npm run dev
```

Open `http://127.0.0.1:<port>`. Use that loopback URL. `localhost` and a LAN IP can break the OAuth callback or the MCP host check.

1. Click **Connect Upwork**.
2. Approve access on Upwork.
3. Choose a freelancer or agency account if more than one is returned.

The callback is `http://127.0.0.1:<port>/api/oauth/callback`. The port comes from `PORT` or `NEXT_PUBLIC_APP_PORT`, otherwise 3000. See `lib/config.ts`.

## Optional model keys

Copy `.env.example` to `.env.local`:

```bash
ANTHROPIC_API_KEY=
# ANTHROPIC_MODEL=claude-sonnet-4-20250514
OPENAI_API_KEY=
# OPENAI_MODEL=gpt-4
```

Keys stay on the server. Without a key, the desk still works. The draft button stays disabled.

## Local MCP bridge

While the desk is running:

```text
http://127.0.0.1:<port>/api/mcp
```

stdio host:

```bash
npm run mcp
```

Claude Desktop example:

```json
{
  "mcpServers": {
    "upwork-workbench": {
      "command": "npx",
      "args": ["tsx", "mcp/stdio.ts"],
      "cwd": "/absolute/path/to/upwork-workbench"
    }
  }
}
```

Prefer `/api/mcp` while the desk is open. The desk and the stdio process share `.data/` and can race on token refresh if both talk to Upwork at once.

## Production-style local start

```bash
npm run build
npm start
```

`npm start` also binds `127.0.0.1`. This is still a local process, not a public deploy.

## Secrets that must not be committed

- `.data/vault.key`
- `.data/vault.bin`
- `.env.local`
- Any real `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`
