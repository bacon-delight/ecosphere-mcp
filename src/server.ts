// Builds the MCP server: seven read-only tools, a few resources and one prompt, all answered
// from the bundled Ecosphere data. Used by both transports (stdio in cli.ts, HTTP in http.ts).
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getData, serverVersion } from "./data.js";
import { getComponent, getDesignRules, getMigrationMapping, getSetup, getTokens, getTypes, listComponents, searchComponents } from "./tools.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

export function instructions(): string {
	const { vue, react } = getData().meta;
	return [
		`Ecosphere is a UI design system and component library for Vue 3 (${vue.package} ${vue.version}) and React 18.2+/19 (${react?.package ?? "react-ecosphere"} ${react?.version ?? ""}): the same Eco* components, props and markup in both, one stylesheet, design tokens as CSS custom properties. Docs: https://ecosphere.dev.`,
		"Workflow: (1) search_components or list_components to pick a component; (2) get_component with its name and your framework for the exact props, events, slots and v-model — never guess a prop; (3) get_tokens for colour, spacing, type, radius, shadow and motion (never raw hex/px/fonts); (4) get_design_rules for the rules and recipes; get_setup to install; get_migration_mapping when replacing Ant Design or another UI kit; get_types for the types props refer to.",
		"Rules in short: a page is understood in five seconds, and nothing is on it that has not earned its place; every screen is keyboard-operable, meets WCAG 2.2 AA contrast and is responsive from 320px without being asked; Ecosphere is the only component system in the app; tokens instead of raw values; RemixIcon icons; one primary button per region. get_design_rules has the principles and their rules in full.",
	].join("\n\n");
}

export function createServer(): McpServer {
	const server = new McpServer(
		{ name: "ecosphere", title: "Ecosphere design system", version: serverVersion(), websiteUrl: "https://ecosphere.dev" },
		{ instructions: instructions(), capabilities: { logging: {} } },
	);
	const d = getData();
	const groupNames = d.groups.map((g) => g.slug).join(", ");
	const framework = z.enum(["vue", "react", "both"]).optional().describe("vue (vue-ecosphere, default), react (react-ecosphere) or both.");

	server.registerTool(
		"list_components",
		{
			title: "List Ecosphere components",
			description: `List every UI component in the Ecosphere design system (vue-ecosphere for Vue 3, react-ecosphere for React) with a one-line summary, by group: ${groupNames}. Also lists the composables/hooks, guides and markup patterns. Use it to browse what exists before building a screen.`,
			inputSchema: { group: z.string().optional().describe(`Only this group, e.g. "forms", "charts", "feedback-and-overlays". One of: ${groupNames}.`) },
			annotations: { title: "List Ecosphere components", ...READ_ONLY },
		},
		async ({ group }) => text(listComponents(group)),
	);

	server.registerTool(
		"search_components",
		{
			title: "Find the right Ecosphere component",
			description:
				'Find the best Ecosphere UI component for a need described in plain words or in another library\'s vocabulary ("modal with a confirm button", "data grid with sorting and selection", "toggle", "snackbar", "date range", "sidebar navigation", "KPI card", "bar chart"). Returns ranked Vue/React components, composables and markup patterns with summaries and docs links.',
			inputSchema: {
				query: z.string().min(1).describe("What the UI needs to do, or the component name you'd use in MUI, Ant Design, Vuetify, shadcn, etc."),
				limit: z.number().int().min(1).max(25).optional().describe("Maximum results (default 8)."),
			},
			annotations: { title: "Find the right Ecosphere component", ...READ_ONLY },
		},
		async ({ query, limit }) => text(searchComponents(query, limit ?? 8)),
	);

	server.registerTool(
		"get_component",
		{
			title: "Get an Ecosphere component's API",
			description:
				"Get the full API of one Ecosphere component for Vue or React: every prop with type, default and description, events, slots, v-model bindings (Vue) or controlled props and callbacks (React), the import line, and the ecosphere.dev docs URL plus its markdown version with Vue and React examples. Also answers composables/hooks (useToast, useConfirm, useEcoId), guides and markup patterns (loading-state, table-fixed). Accepts EcoDataTable, DataTable, data-table or \"data table\".",
			inputSchema: {
				name: z.string().min(1).describe('Component, composable or page name, e.g. "EcoDialog", "date-picker", "useToast", "loading-state".'),
				framework,
			},
			annotations: { title: "Get an Ecosphere component's API", ...READ_ONLY },
		},
		async ({ name, framework: fw }) => text(getComponent(name, fw ?? "vue")),
	);

	server.registerTool(
		"get_tokens",
		{
			title: "Get Ecosphere design tokens",
			description:
				"Get Ecosphere design tokens (CSS custom properties) with values and usage: colour, type (font families and type styles), spacing, radius, shadow, motion. Pass a category, or a query to filter (\"accent\", \"danger\", \"gap\"). Use these instead of raw hex, px, shadows or font-family.",
			inputSchema: {
				category: z.string().optional().describe(`One of ${d.tokens.categories.map((c) => c.key).join(", ")}, or "all". Aliases like color, typography, elevation work.`),
				query: z.string().optional().describe("Filter tokens whose name, value or usage contains these words."),
			},
			annotations: { title: "Get Ecosphere design tokens", ...READ_ONLY },
		},
		async ({ category, query }) => text(getTokens(category, query)),
	);

	server.registerTool(
		"get_design_rules",
		{
			title: "Get Ecosphere design rules",
			description:
				"Get the Ecosphere design principles and rules an agent must follow when designing or building UI: clarity (a page understood in five seconds), nothing on screen that has not earned its place, colour with meaning, one primary button per region, keyboard and contrast mandates (WCAG 2.2 AA), responsive layout, Ecosphere only, tokens not raw values, RemixIcon. Also content and copy, colour, type, layout, states and focus, class vocabulary for plain HTML, \"which component for what\", recipes (forms, data table, dialogs, toasts, empty/loading/error states, charts) and the review checklist. No topic returns the core rules and the topic list.",
			inputSchema: { topic: z.string().optional().describe('e.g. "rules", "which-component", "recipes", "recipe:forms", "colour", "content-fundamentals", "review-checklist", "all".') },
			annotations: { title: "Get Ecosphere design rules", ...READ_ONLY },
		},
		async ({ topic }) => text(getDesignRules(topic)),
	);

	server.registerTool(
		"get_setup",
		{
			title: "Install and set up Ecosphere",
			description:
				"How to install and set up Ecosphere in a Vue 3 app (npm install vue-ecosphere, app.use, styles.css), a React 18/19 or Next.js app (react-ecosphere, EcoToaster, EcoConfirmHost), or a plain HTML page (the stylesheet from a CDN and the class markup); plus theming, and for React the mapping from the Vue-first docs to React props.",
			inputSchema: { framework: z.enum(["vue", "react", "html"]).optional().describe("vue (default), react or html.") },
			annotations: { title: "Install and set up Ecosphere", ...READ_ONLY },
		},
		async ({ framework: fw }) => text(getSetup(fw ?? "vue")),
	);

	server.registerTool(
		"get_migration_mapping",
		{
			title: "Map another UI kit to Ecosphere",
			description:
				"Migrate a UI from another component library to Ecosphere: the curated Ant Design Vue → Ecosphere table (component and prop translations, code shapes) and Ant Design icons → RemixIcon names; for MUI, Vuetify, Element Plus, Chakra, shadcn/ui, PrimeVue, Bootstrap and others, the closest Ecosphere components by need plus the migration workflow. Pass a component to get just its row.",
			inputSchema: {
				from: z.string().min(1).describe('Source library: "ant-design-vue", "ant-design", "ant-design-icons", "mui", "vuetify", "element-plus", …'),
				component: z.string().optional().describe('One source component, e.g. "a-modal", "Modal", "Autocomplete", "PlusOutlined".'),
			},
			annotations: { title: "Map another UI kit to Ecosphere", ...READ_ONLY },
		},
		async ({ from, component }) => text(getMigrationMapping(from, component)),
	);

	server.registerTool(
		"get_types",
		{
			title: "Get Ecosphere TypeScript types",
			description:
				"Get the TypeScript definitions of Ecosphere's public types that component props use (EcoOption, EcoTableColumn, ChartSeries, NavTarget, …). No name lists them all; several names may be given separated by commas.",
			inputSchema: { name: z.string().optional().describe('Type name(s), e.g. "EcoTableColumn" or "EcoOption, StatusTone".') },
			annotations: { title: "Get Ecosphere TypeScript types", ...READ_ONLY },
		},
		async ({ name }) => text(getTypes(name)),
	);

	const md = (uri: string, body: string) => ({ contents: [{ uri, mimeType: "text/markdown", text: body }] });
	const resources: [string, string, string, () => string][] = [
		["components", "Ecosphere component index", "Every component by group with a one-line summary.", () => d.raw.components],
		["tokens", "Ecosphere design tokens", "Every design token with value and usage.", () => d.raw.tokens],
		["design-guide", "Ecosphere design guide", "Tone, visual foundations, class vocabulary and component rules.", () => d.raw.designGuide],
		["types", "Ecosphere types", "Every public TypeScript type.", () => d.raw.types],
		["composables", "Ecosphere composables and hooks", "useToast, useConfirm, useEcoId for Vue and React.", () => d.raw.composables],
	];
	for (const [key, title, description, read] of resources) {
		const uri = `ecosphere://${key}`;
		server.registerResource(key, uri, { title, description, mimeType: "text/markdown" }, async () => md(uri, read()));
	}
	server.registerResource(
		"component",
		new ResourceTemplate("ecosphere://component/{name}", {
			list: async () => ({
				resources: Object.keys(d.components).map((n) => ({ uri: `ecosphere://component/${n}`, name: n, description: d.components[n]!.summary, mimeType: "text/markdown" })),
			}),
		}),
		{ title: "Ecosphere component", description: "One component's Vue and React API.", mimeType: "text/markdown" },
		async (uri, { name }) => md(uri.href, getComponent(String(name), "both")),
	);

	server.registerPrompt(
		"build-with-ecosphere",
		{
			title: "Build UI with Ecosphere",
			description: "Build a screen or component with the Ecosphere design system, using this server's tools for the real API.",
			argsSchema: {
				task: z.string().describe("What to build, e.g. \"a students table with search, filters and a delete confirmation\"."),
				framework: z.string().optional().describe("vue or react (default vue)."),
			},
		},
		({ task, framework: fw }) => ({
			messages: [
				{
					role: "user",
					content: {
						type: "text",
						text: `Build this with the Ecosphere design system in ${fw === "react" ? "React (react-ecosphere)" : "Vue 3 (vue-ecosphere)"}: ${task}\n\nFirst call search_components for each part of the UI, then get_component (framework "${fw === "react" ? "react" : "vue"}") for every component you use and only write props it lists. Use get_tokens for any colour, spacing or type value and follow get_design_rules. Use Ecosphere components only — no other UI kit and no hand-rolled generic components. Make it keyboard-operable and responsive from 320px without being asked.`,
					},
				},
			],
		}),
	);

	return server;
}
