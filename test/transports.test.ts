import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleMcpRequest, startHttpServer } from "../src/http.js";

describe("Streamable HTTP", () => {
	let server: Awaited<ReturnType<typeof startHttpServer>>;
	let base: string;
	beforeAll(async () => {
		server = await startHttpServer(0, "127.0.0.1");
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});
	afterAll(() => new Promise<void>((r) => server.close(() => r())));

	it("answers an MCP client on /mcp", async () => {
		const client = new Client({ name: "http-test", version: "0.0.0" });
		await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
		const { tools } = await client.listTools();
		expect(tools.length).toBe(8);
		const res = await client.callTool({ name: "get_component", arguments: { name: "EcoButton" } });
		expect((res.content as { text: string }[])[0]!.text).toContain("EcoButton");
		await client.close();
	});

	it("serves info, health, CORS and rejects GET on /mcp", async () => {
		const info = (await (await fetch(`${base}/`)).json()) as { mcp: { endpoint: string } };
		expect(info.mcp.endpoint).toBe("/mcp");
		expect((await fetch(`${base}/health`)).status).toBe(200);
		const pre = await fetch(`${base}/mcp`, { method: "OPTIONS" });
		expect(pre.status).toBe(204);
		expect(pre.headers.get("access-control-allow-origin")).toBe("*");
		expect((await fetch(`${base}/mcp`)).status).toBe(405);
		expect((await fetch(`${base}/nope`)).status).toBe(404);
	});

	it("rejects a malformed body", async () => {
		const res = await fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: "{" });
		expect(res.status).toBe(400);
	});
});

describe("serverless handler with a pre-parsed body (Vercel)", () => {
	it("handles tools/list from req.body", async () => {
		const { createServer } = await import("node:http");
		// Drain the stream first and hand the parsed body over as req.body, as Vercel does.
		const srv = createServer((req: IncomingMessage, res: ServerResponse) => {
			const chunks: Buffer[] = [];
			req.on("data", (c: Buffer) => chunks.push(c));
			req.on("end", () => {
				const body: unknown = JSON.parse(Buffer.concat(chunks).toString());
				void handleMcpRequest(Object.assign(req, { body }), res);
			});
		});
		await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
		const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/mcp`;
		const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
		const init = await fetch(url, {
			method: "POST",
			headers,
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } }),
		});
		expect(init.status).toBe(200);
		expect(((await init.json()) as { result: { serverInfo: { name: string } } }).result.serverInfo.name).toBe("ecosphere");
		const list = await fetch(url, { method: "POST", headers: { ...headers, "Mcp-Protocol-Version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) });
		expect(((await list.json()) as { result: { tools: unknown[] } }).result.tools.length).toBe(8);
		await new Promise<void>((r) => srv.close(() => r()));
	});
});

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
describe.skipIf(!existsSync(cli))("stdio (built CLI)", () => {
	it("answers every tool over stdio", async () => {
		const client = new Client({ name: "stdio-test", version: "0.0.0" });
		await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli] }));
		const calls: [string, Record<string, unknown>][] = [
			["list_components", {}],
			["search_components", { query: "modal" }],
			["get_component", { name: "EcoButton", framework: "react" }],
			["get_tokens", { category: "spacing" }],
			["get_design_rules", {}],
			["get_setup", { framework: "vue" }],
			["get_migration_mapping", { from: "ant-design-vue", component: "a-table" }],
			["get_types", { name: "EcoTableColumn" }],
		];
		for (const [name, args] of calls) {
			const res = await client.callTool({ name, arguments: args });
			expect(res.isError ?? false, name).toBe(false);
			expect((res.content as { text: string }[])[0]!.text.length, name).toBeGreaterThan(100);
		}
		await client.close();
	});
});

describe.skipIf(!existsSync(cli))("Vercel entry", () => {
	it("api/mcp.js exports the HTTP handler", async () => {
		// @ts-expect-error -- plain JS entry with no types
		const mod = (await import("../api/mcp.js")) as { default: { name: string } };
		expect(typeof mod.default).toBe("function");
		expect(mod.default.name).toBe(handleMcpRequest.name);
	});
});
