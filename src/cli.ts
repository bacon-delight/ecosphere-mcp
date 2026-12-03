#!/usr/bin/env node
// ecosphere-mcp: stdio by default (`npx -y ecosphere-mcp`), or Streamable HTTP with --http.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { serverVersion } from "./data.js";
import { startHttpServer } from "./http.js";
import { createServer } from "./server.js";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => {
	const i = args.indexOf(name);
	return i === -1 ? undefined : args[i + 1];
};

if (flag("--help") || flag("-h")) {
	process.stdout.write(
		[
			"ecosphere-mcp — MCP server for the Ecosphere design system (vue-ecosphere, react-ecosphere)",
			"",
			"Usage:",
			"  npx -y ecosphere-mcp                 stdio (for Claude Code, Claude Desktop, Cursor, VS Code, Codex…)",
			"  npx -y ecosphere-mcp --http [--port 3333] [--host 127.0.0.1]",
			"                                       Streamable HTTP at http://<host>:<port>/mcp",
			"  npx -y ecosphere-mcp --version",
			"",
			"Hosted: https://mcp.ecosphere.dev/mcp · Docs: https://ecosphere.dev",
			"",
		].join("\n"),
	);
} else if (flag("--version") || flag("-v")) {
	process.stdout.write(serverVersion() + "\n");
} else if (flag("--http")) {
	const port = Number(value("--port") ?? process.env.PORT ?? 3333);
	const host = value("--host") ?? process.env.HOST ?? "127.0.0.1";
	await startHttpServer(port, host);
	process.stderr.write(`ecosphere-mcp ${serverVersion()} listening on http://${host}:${port}/mcp\n`);
} else {
	const server = createServer();
	await server.connect(new StdioServerTransport());
}
