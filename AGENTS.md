# AGENTS.md

Operating notes for AI coding agents (Claude Code, Codex, Cursor, Copilot and others) working in this repository. Everything here is derived from the files actually in the tree, so trust it over guesses, and update it when the facts change.

## What this repository is

A CREATE2 vanity address grinder: a browser site, an HTTP API, a CLI and an MCP server that search salts for a deterministic contract address, check it is free on every supported EVM chain, and verify EIP-712 grind attestations. No private key is involved anywhere.

- Homepage: https://create2-vanity.nirholas.workers.dev
- Source: https://github.com/nirholas/create2-vanity
- Primary language: JavaScript
- License: Apache License 2.0 (see the LICENSE file)

## Repository layout

- `src/`: the library (CREATE2 derivation, grinders, attestations, post-quantum co-signature, chain registry) and `src/ui/` for the site.
- `index.html`, `deploy.html`, `verify.html`, `docs.html`: the four Vite pages. Their canonical, Open Graph and Twitter tags use the live site host.
- `server/`: one Fetch handler (`app.mjs`) shared by the Node server (`index.mjs`) and the Cloudflare Worker (`worker/index.js`), plus the discovery documents (`discovery.mjs`: robots.txt, sitemap.xml, llms.txt, openapi.json, `/.well-known/*`).
- `cli/create2-vanity.js` and `mcp/index.js`: the command line and the MCP server (`create2-vanity mcp`).
- `public/`: static files copied into the build (`favicon.svg`, `og.png`).
- `tests/`: `node --test` suites. `docs/`: derivation, attestation protocol, deploy guide.
- `wrangler.toml`: Worker config. `html_handling = "none"` is deliberate, so `/deploy.html` is served as itself instead of redirecting to `/deploy`.

Tests live in `tests/`. Add or update a test next to the code you change.

## Setup

```bash
npm install
```

## Commands

| Task | Command |
|---|---|
| dev | `npm run dev` |
| start | `npm start` |
| build | `npm run build` |
| test | `npm test` |
| build image | `docker build .` |
| deploy the Worker | `npm run build && npx wrangler deploy` |

Run the test and lint commands above before you consider a change finished. If a command fails on code you did not touch, say so in your report instead of silently skipping it.

## Conventions

- `.env` files are gitignored; never commit credentials, and read configuration from environment variables.
- Commit messages follow Conventional Commits (`type(scope): summary`), matching the existing history.
- Read `CONTRIBUTING.md` before opening a pull request.
- Read the surrounding code before adding to it, and match its naming, file organisation and error-handling style.
- Keep `README.md` accurate: if a change alters behaviour, commands or configuration, update the docs in the same commit.
- Do not leave TODO comments, stub functions, placeholder data or commented-out code behind. Finish what you start or leave it out.
- Small, focused commits with a subject line that describes the change, not the act of committing.

## Where to raise things

- Bugs and feature requests: https://github.com/nirholas/create2-vanity/issues
- Questions and ideas: https://github.com/nirholas/create2-vanity/discussions
- Security issues: follow `SECURITY.md`, never a public issue.
