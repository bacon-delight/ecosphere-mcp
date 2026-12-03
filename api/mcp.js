// Vercel Function behind https://mcp.ecosphere.dev/mcp (vercel.json rewrites /mcp here).
// The handler is the package's own Streamable HTTP handler, built into dist/ by `npm run build`.
export { handleMcpRequest as default } from "../dist/http.js";
