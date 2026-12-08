import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getData } from "../src/data.js";
import { search } from "../src/search.js";
import { createServer } from "../src/server.js";

let client: Client;

beforeAll(async () => {
	const server = createServer();
	const [a, b] = InMemoryTransport.createLinkedPair();
	client = new Client({ name: "test", version: "0.0.0" });
	await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(async () => client.close());

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
	const res = await client.callTool({ name, arguments: args });
	expect(res.isError ?? false).toBe(false);
	const content = res.content as { type: string; text: string }[];
	expect(content[0]?.type).toBe("text");
	return content[0]!.text;
}

describe("data", () => {
	it("covers every component the library exports", () => {
		const d = getData();
		expect(d.meta.componentCount).toBeGreaterThan(90);
		expect(d.meta.vue.package).toBe("vue-ecosphere");
		expect(d.meta.react?.package).toBe("react-ecosphere");
		for (const c of Object.values(d.components)) {
			expect(c.summary, c.name).toBeTruthy();
			expect(c.vue, c.name).toContain("vue-ecosphere");
			expect(d.pages[c.page], c.name).toBeDefined();
		}
		expect(d.groups.flatMap((g) => g.components).sort()).toEqual(Object.keys(d.components).sort());
	});
});

describe("server", () => {
	it("lists the tools with read-only annotations and descriptions", async () => {
		const { tools } = await client.listTools();
		expect(tools.map((t) => t.name).sort()).toEqual(
			["get_component", "get_design_rules", "get_migration_mapping", "get_setup", "get_tokens", "get_types", "list_components", "search_components"].sort(),
		);
		for (const t of tools) {
			expect(t.description!.length, t.name).toBeGreaterThan(80);
			expect(t.annotations?.readOnlyHint, t.name).toBe(true);
			expect(t.annotations?.openWorldHint, t.name).toBe(false);
		}
	});

	it("sends instructions naming the library versions", () => {
		const text = client.getInstructions() ?? "";
		expect(text).toContain(`vue-ecosphere ${getData().meta.vue.version}`);
		expect(text).toContain("get_component");
	});
});

describe("list_components", () => {
	it("lists every group and component", async () => {
		const text = await call("list_components");
		for (const g of getData().groups) expect(text).toContain(`## ${g.name}`);
		expect(text).toContain("`EcoDataTable`");
		expect(text).toContain("`useToast`");
	});
	it("filters by group", async () => {
		const text = await call("list_components", { group: "charts" });
		expect(text).toContain("`EcoBarChart`");
		expect(text).not.toContain("`EcoButton`");
	});
	it("explains an unknown group", async () => {
		expect(await call("list_components", { group: "nope" })).toMatch(/No group "nope"/);
	});
});

describe("search_components", () => {
	const top = (q: string) => search(q, 3).map((h) => h.name);
	it.each([
		["modal dialog", "EcoDialog"],
		["data grid with sorting and selection", "EcoDataTable"],
		["toggle", "EcoSwitch"],
		["date picker", "EcoDatePicker"],
		["accordion", "EcoDisclosureGroup"],
		["side panel", "EcoDrawer"],
		["bar chart", "EcoBarChart"],
		["stepper", "EcoProgressSteps"],
		["snackbar notification", "useToast"],
	])("%s → %s", (q, expected) => {
		expect(top(q)).toContain(expected);
	});
	it("answers through the tool", async () => {
		const text = await call("search_components", { query: "sidebar navigation", limit: 5 });
		expect(text).toContain("EcoAppShell");
		expect(text).toContain("get_component");
	});
	it("says when nothing matches", async () => {
		expect(await call("search_components", { query: "zzqx" })).toMatch(/Nothing in Ecosphere matches/);
	});
});

describe("get_component", () => {
	it("returns the Vue API with docs links", async () => {
		const text = await call("get_component", { name: "EcoDialog" });
		expect(text).toContain('import { EcoDialog } from "vue-ecosphere"');
		expect(text).toContain("`confirmLabel`");
		expect(text).toContain("v-model:open");
		expect(text).toContain("https://ecosphere.dev/docs/feedback/dialog");
		expect(text).toContain("https://ecosphere.dev/docs/feedback/dialog.md");
		expect(text).not.toContain('from "react-ecosphere"');
	});
	it("returns the React API", async () => {
		const text = await call("get_component", { name: "dialog", framework: "react" });
		expect(text).toContain('import { EcoDialog } from "react-ecosphere"');
		expect(text).toContain("`onOpenChange`");
		expect(text).not.toContain('from "vue-ecosphere"');
	});
	it("accepts kebab, spaced and bare names", async () => {
		for (const name of ["data-table", "data table", "DataTable", "ecodatatable", "<EcoDataTable />"]) {
			expect(await call("get_component", { name }), name).toMatch(/^# EcoDataTable/);
		}
	});
	it("returns both frameworks and the types used", async () => {
		const text = await call("get_component", { name: "EcoSelect", framework: "both" });
		expect(text).toContain('from "vue-ecosphere"');
		expect(text).toContain('from "react-ecosphere"');
		expect(text).toMatch(/Types used here: .*`EcoOption`/);
	});
	it("answers composables, guides and patterns", async () => {
		expect(await call("get_component", { name: "useToast", framework: "react" })).toContain("## React");
		expect(await call("get_component", { name: "loading-state" })).toMatch(/LoadingState/);
		expect(await call("get_component", { name: "getting-started" })).toMatch(/Getting started/);
	});
	it("lists the components of a multi-component page", async () => {
		expect(await call("get_component", { name: "app-shell" })).toContain("`EcoNavItem`");
	});
	it("suggests on a miss", async () => {
		expect(await call("get_component", { name: "Modal" })).toMatch(/EcoDialog/);
	});
});

describe("get_tokens", () => {
	it("lists the categories", async () => {
		const text = await call("get_tokens");
		for (const c of getData().tokens.categories) expect(text).toContain(`\`${c.key}\``);
	});
	it("returns a category by alias", async () => {
		const text = await call("get_tokens", { category: "color" });
		expect(text).toContain("`--accent`");
		expect(text).toMatch(/#[0-9a-f]{6}/i);
	});
	it("filters by query", async () => {
		const text = await call("get_tokens", { query: "danger" });
		expect(text).toContain("--danger");
		expect(text).not.toContain("`--surface-sunken`");
	});
	it("returns everything with all", async () => {
		expect(await call("get_tokens", { category: "all" })).toBe(getData().raw.tokens);
	});
	it("explains an unknown category", async () => {
		expect(await call("get_tokens", { category: "sparkles" })).toMatch(/No token category/);
	});
});

describe("get_design_rules", () => {
	it("returns the core rules and topics", async () => {
		const text = await call("get_design_rules");
		expect(text).toMatch(/One primary button per region/i);
		expect(text).toContain("`recipes`");
	});
	it("returns a topic, a recipe and which-component", async () => {
		expect(await call("get_design_rules", { topic: "colour" })).toMatch(/Colour/);
		expect(await call("get_design_rules", { topic: "recipe:forms" })).toContain("EcoTextField");
		expect(await call("get_design_rules", { topic: "which-component" })).toContain("EcoAppShell");
		expect(await call("get_design_rules", { topic: "review checklist" })).toMatch(/Review checklist/);
	});
	it("answers to the skill's own section names", async () => {
		expect(await call("get_design_rules", { topic: "principles" })).toMatch(/principles and rules/);
		expect(await call("get_design_rules", { topic: "before you ship" })).toMatch(/Review checklist/);
		expect(await call("get_design_rules", { topic: "gaps and defects" })).toMatch(/falls short/);
	});
	it("explains an unknown topic", async () => {
		expect(await call("get_design_rules", { topic: "zzqx" })).toMatch(/No design topic/);
	});
});

describe("get_setup", () => {
	it("covers Vue", async () => {
		const text = await call("get_setup");
		expect(text).toContain("npm install vue-ecosphere");
		expect(text).toContain(".use(Ecosphere)");
		expect(text).toContain('import "vue-ecosphere/styles.css"');
	});
	it("covers React with the Vue → React mapping", async () => {
		const text = await call("get_setup", { framework: "react" });
		expect(text).toContain("npm install react-ecosphere");
		expect(text).toContain("EcoToaster");
		expect(text).toContain("onOpenChange");
	});
	it("covers plain HTML", async () => {
		const text = await call("get_setup", { framework: "html" });
		expect(text).toContain("ecosphere.css");
		expect(text).toContain("btn--primary");
	});
});

describe("get_migration_mapping", () => {
	it("returns the whole Ant Design Vue table", async () => {
		const text = await call("get_migration_mapping", { from: "ant-design-vue" });
		expect(text).toContain("`a-modal`");
		expect(text).toContain("`EcoDialog`");
		expect(text).toContain("## Code shapes");
	});
	it("returns one row, for antd too", async () => {
		const text = await call("get_migration_mapping", { from: "antd", component: "Modal" });
		expect(text).toContain("`EcoDialog`");
		expect(text).toContain("Ant Design for React");
		expect(text).not.toContain("`a-button`");
	});
	it("maps icons", async () => {
		expect(await call("get_migration_mapping", { from: "ant-design-icons", component: "PlusOutlined" })).toContain("`add-line`");
	});
	it("suggests by need for other kits", async () => {
		const text = await call("get_migration_mapping", { from: "mui", component: "Dialog" });
		expect(text).toContain("no curated");
		expect(text).toContain("EcoDialog");
		expect(await call("get_migration_mapping", { from: "vuetify" })).toContain("Which component for what");
	});
});

describe("get_types", () => {
	it("lists and returns types", async () => {
		expect(await call("get_types")).toContain("`EcoTableColumn`");
		const text = await call("get_types", { name: "EcoOption, StatusTone" });
		expect(text).toContain("export interface EcoOption");
		expect(text).toContain("export type StatusTone");
	});
	it("explains a miss", async () => {
		expect(await call("get_types", { name: "Column" })).toMatch(/Close: .*EcoTableColumn/);
	});
});

describe("resources and prompts", () => {
	it("serves the references", async () => {
		const { resources } = await client.listResources();
		const uris = resources.map((r) => r.uri);
		expect(uris).toContain("ecosphere://tokens");
		expect(uris).toContain("ecosphere://component/EcoButton");
		const res = await client.readResource({ uri: "ecosphere://component/EcoButton" });
		expect((res.contents[0] as { text: string }).text).toContain('from "react-ecosphere"');
	});
	it("has the build prompt", async () => {
		const res = await client.getPrompt({ name: "build-with-ecosphere", arguments: { task: "a login form", framework: "react" } });
		expect((res.messages[0]!.content as { text: string }).text).toContain("react-ecosphere");
	});
});
