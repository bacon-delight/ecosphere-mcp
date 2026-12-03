// Streamable HTTP transport, stateless: every POST gets a fresh server and transport, so it runs
// the same on a long-lived Node server (`ecosphere-mcp --http`) and in a serverless function
// (api/mcp.js on Vercel, where req.body arrives already parsed). No sessions, no auth, no
// cookies, and nothing about the caller is stored or logged.
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { getData, serverVersion } from "./data.js";
import { createServer } from "./server.js";

const MAX_BODY = 1024 * 1024;

function cors(res: ServerResponse): void {
	res.setHeader("Access-Control-Allow-Origin", "*");
	res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
	res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID");
	res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id, Mcp-Protocol-Version");
}

function json(res: ServerResponse, status: number, body: unknown): void {
	res.statusCode = status;
	res.setHeader("Content-Type", "application/json");
	res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of req) {
		size += (chunk as Buffer).length;
		if (size > MAX_BODY) throw new Error("Request body too large");
		chunks.push(chunk as Buffer);
	}
	const raw = Buffer.concat(chunks).toString("utf8");
	return raw ? JSON.parse(raw) : undefined;
}

/** Information about the server, for GET on / (and anyone who opens the URL in a browser). */
export function serverInfo() {
	const { meta } = getData();
	return {
		name: "ecosphere-mcp",
		version: serverVersion(),
		description: "MCP server for the Ecosphere design system (vue-ecosphere and react-ecosphere).",
		mcp: { endpoint: "/mcp", transport: "streamable-http", auth: "none" },
		data: { "vue-ecosphere": meta.vue.version, "react-ecosphere": meta.react?.version ?? null, skill: meta.skillRelease },
		docs: "https://ecosphere.dev",
		repository: "https://github.com/bacon-delight/ecosphere-mcp",
	};
}

/**
 * Handle one MCP request (POST) on the Streamable HTTP endpoint. `req.body`, if a framework has
 * already parsed it, is used as is; otherwise the body is read from the stream.
 */
export async function handleMcpRequest(req: IncomingMessage & { body?: unknown }, res: ServerResponse): Promise<void> {
	cors(res);
	if (req.method === "OPTIONS") {
		res.statusCode = 204;
		res.end();
		return;
	}
	if (req.method !== "POST") {
		res.setHeader("Allow", "POST, OPTIONS");
		json(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed: this stateless server takes POST only." }, id: null });
		return;
	}
	let body: unknown;
	try {
		body = req.body !== undefined ? req.body : await readBody(req);
	} catch {
		json(res, 400, { jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null });
		return;
	}
	const server = createServer();
	const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
	res.on("close", () => {
		void transport.close();
		void server.close();
	});
	try {
		await server.connect(transport);
		await transport.handleRequest(req, res, body);
	} catch {
		if (!res.headersSent) json(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
	}
}

/** A plain Node HTTP server: POST /mcp for MCP, GET / and /health for information. */
export function startHttpServer(port = 3333, host = "127.0.0.1"): Promise<Server> {
	const server = createHttpServer((req, res) => {
		const path = new URL(req.url ?? "/", "http://localhost").pathname;
		if (path === "/mcp" || path === "/mcp/") {
			void handleMcpRequest(req, res);
			return;
		}
		cors(res);
		if (req.method === "GET" && (path === "/" || path === "/health")) {
			json(res, 200, path === "/health" ? { ok: true } : serverInfo());
			return;
		}
		json(res, 404, { error: "Not found. The MCP endpoint is POST /mcp." });
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, host, () => resolve(server));
	});
}
