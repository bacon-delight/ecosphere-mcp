# Privacy policy

Last updated: 7 December 2026

This policy covers the Ecosphere MCP server (`ecosphere-mcp`), published from https://github.com/bacon-delight/ecosphere-mcp: the npm package you run locally and the hosted endpoint at `https://mcp.ecosphere.dev/mcp`.

## What the server collects

Nothing. The server answers every request from public Ecosphere documentation bundled inside the package. It has no accounts, no sign-in, no cookies, no analytics and no telemetry, and it calls no other service while answering. The server's code does not store or log anything about who calls it or what they ask. The maintainers receive no data from your use of it.

## Running it locally

`npx -y ecosphere-mcp` runs entirely on your machine, over stdio. Nothing you send it leaves your machine. Downloading the package from the npm registry is subject to npm's own privacy policy.

## The hosted endpoint

`https://mcp.ecosphere.dev/mcp` runs on Vercel. As with any website, Vercel processes each request to deliver it and may keep standard request logs (such as IP address, time and URL) under its own privacy policy: https://vercel.com/legal/privacy-policy. The maintainers do not use those logs to identify or profile anyone. If you'd rather nothing reach a hosted service, run the server locally instead.

## What your AI client does

Your MCP client (Claude, ChatGPT, Cursor, VS Code or another) decides what it sends to the server, and processes the answers under its provider's privacy policy. The server's tools only take search terms and component names; don't put private data in them.

## Children

The server is a developer tool and is not directed at children.

## Changes and contact

Changes to this policy are published in this repository, with their history in git. Questions: https://github.com/bacon-delight/ecosphere-mcp/issues
