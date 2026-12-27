# Overview

## What this is

A local freelancer workbench. It is an MCP **client** of Upwork's official server, and it also exposes a local MCP **bridge** so Claude Desktop, Cursor, or another host can reuse the same signed-in session.

It does not reimplement Upwork. Job search, proposals, invitations, offers, contracts, milestones, and messages go through `https://mcp.upwork.com/mcp`.

## Who it is for

A freelancer or agency user (`TALENT` or `FL_AGENCY`) working on their own machine. The desk is not a multi-tenant hosted product.

## What shipped

- OAuth 2.1 sign-in with dynamic client registration. No Upwork API key.
- Encrypted local vault in `.data/`.
- Desk views: matched jobs, saved jobs, proposals, invitations, offers, contracts, messages, profile.
- Proposal flow: draft, preview, second confirmation, then `confirm_preview`. Binding money or contract actions finish on upwork.com when Upwork returns `finalize_url`.
- Account-bound writes, independent milestone reviews and duplicate confirmation protection. An uncertain result requires checking Upwork before creating a replacement.
- Optional Claude or OpenAI cover-letter draft. The draft never submits.
- Local MCP bridge over Streamable HTTP (`/api/mcp`) and stdio (`npm run mcp`).

## What this is not

- Not a custom Upwork API wrapper.
- Not a public MCP server.
- Not an auto-bidder. Writes stay behind confirmation.
- Not a bulk scraper. Search narrowly and keep MCP cache short.

## Repo

- Remote: `https://github.com/EPW80/upwork-workbench`
- Branch: `main`
- Stack: Next.js 16.5.3 App Router, React 19.3.1, TypeScript, MCP TypeScript SDK v2 (`@modelcontextprotocol/client` and `@modelcontextprotocol/server`)

Day-to-day run instructions also live in [README.md](../../README.md).
