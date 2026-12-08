// The tool handlers, as plain functions that return markdown. server.ts registers them.
// Everything they return comes from the bundled data (data/index.json).
import { getData, type ComponentEntry, type PageEntry, type TokenRow } from "./data.js";
import { search } from "./search.js";

export type Framework = "vue" | "react" | "both";

const slug = (s: string) =>
	s
		.toLowerCase()
		.replace(/&/g, "and")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

const pascal = (s: string) =>
	s
		.split(/[^A-Za-z0-9]+/)
		.filter(Boolean)
		.map((w) => w[0]!.toUpperCase() + w.slice(1))
		.join("");

function versionLine(framework: Framework = "both"): string {
	const { vue, react } = getData().meta;
	const parts = [];
	if (framework !== "react") parts.push(`${vue.package} ${vue.version}`);
	if (framework !== "vue" && react) parts.push(`${react.package} ${react.version}`);
	return parts.join(" · ");
}

function suggestions(query: string): string {
	const hits = search(query, 5);
	if (!hits.length) return "Call `list_components` to see every component.";
	return "Did you mean:\n" + hits.map((h) => `- \`${h.name}\` (${h.kind}) — ${h.summary}`).join("\n");
}

// -------------------------------------------------------------------------------------------
// list_components
// -------------------------------------------------------------------------------------------
export function listComponents(group?: string): string {
	const d = getData();
	const groups = group ? d.groups.filter((g) => g.slug === slug(group) || g.slug.startsWith(slug(group)) || slug(group).startsWith(g.slug.split("-")[0]!)) : d.groups;
	if (group && !groups.length) {
		return `No group "${group}". Groups: ${d.groups.map((g) => `\`${g.name}\``).join(", ")}.`;
	}
	const out = [
		`# Ecosphere components${group ? ` — ${groups.map((g) => g.name).join(", ")}` : ""}`,
		"",
		`${d.meta.componentCount} components in ${versionLine()}. The same names, props and markup in Vue (\`import { EcoButton } from "vue-ecosphere"\`) and React (\`import { EcoButton } from "react-ecosphere"\`). Call \`get_component\` with a name for its full API.`,
	];
	for (const g of groups) {
		out.push("", `## ${g.name}`, "");
		for (const name of g.components) out.push(`- \`${name}\` — ${d.components[name]!.summary}`);
	}
	if (!group) {
		out.push("", "## Composables and hooks", "");
		for (const k of Object.values(d.composables)) out.push(`- \`${k.name}\` — Vue composable and React hook; \`get_component\` with this name.`);
		out.push("", "## Guides and markup patterns", "");
		for (const p of d.guides) out.push(`- ${p.name} (\`${p.page}\`, ${p.group})${p.summary ? ` — ${p.summary}` : ""}`);
		out.push("", `Groups: ${d.groups.map((g) => `\`${g.slug}\``).join(", ")}.`);
	}
	return out.join("\n");
}

// -------------------------------------------------------------------------------------------
// search_components
// -------------------------------------------------------------------------------------------
export function searchComponents(query: string, limit = 8): string {
	const hits = search(query, limit);
	if (!hits.length) return `Nothing in Ecosphere matches "${query}". ${suggestions("")}`;
	const out = [`# Ecosphere matches for "${query}"`, ""];
	for (const h of hits) {
		out.push(`- \`${h.name}\` (${h.kind}${h.group ? `, ${h.group}` : ""}) — ${h.summary}${h.docsUrl ? ` · ${h.docsUrl}` : ""}`);
	}
	const top = hits[0]!;
	out.push("", `Next: \`get_component\` with \`${top.kind === "pattern" || top.kind === "guide" ? top.page : top.name}\` for the exact API in your framework.`);
	return out.join("\n");
}

// -------------------------------------------------------------------------------------------
// get_component
// -------------------------------------------------------------------------------------------
type Resolved =
	| { kind: "component"; entry: ComponentEntry }
	| { kind: "composable"; name: string }
	| { kind: "page"; page: PageEntry };

export function resolveName(raw: string): Resolved | undefined {
	const d = getData();
	const name = raw.trim().replace(/^<|\/?>$/g, "").trim();
	if (!name) return undefined;
	const lower = name.toLowerCase();
	const byLower = (keys: string[]) => keys.find((k) => k.toLowerCase() === lower);
	const comp = d.components[name] ?? d.components[byLower(Object.keys(d.components)) ?? ""] ?? d.components["Eco" + pascal(name.replace(/^eco[-\s]?/i, ""))];
	if (comp) return { kind: "component", entry: comp };
	const composable = byLower(Object.keys(d.composables));
	if (composable) return { kind: "composable", name: composable };
	const page = d.pages[slug(name)] ?? Object.values(d.pages).find((p) => slug(p.title) === slug(name));
	if (page) {
		if (page.components.length === 1) return { kind: "component", entry: d.components[page.components[0]!]! };
		return { kind: "page", page };
	}
	return undefined;
}

function referencedTypes(text: string): string[] {
	const names = Object.keys(getData().types).filter((n) => n.length > 3);
	return names.filter((n) => new RegExp(`\\b${n}\\b`).test(text));
}

function componentMarkdown(c: ComponentEntry, framework: Framework): string {
	const d = getData();
	const page = d.pages[c.page]!;
	const vueAt = c.vue.search(/^\*\*Vue\*\*/m);
	const description = (vueAt === -1 ? c.description : c.vue.slice(0, vueAt)).trim();
	const vueApi = vueAt === -1 ? c.vue : c.vue.slice(vueAt).trim();
	const siblings = page.components.filter((n) => n !== c.name);
	const out = [
		`# ${c.name}`,
		"",
		`${versionLine(framework)} · Group: ${c.group}`,
		page.docsUrl ? `Docs with live Vue and React examples and the plain-HTML markup: ${page.docsUrl}` : "",
		page.markdownUrl ? `The same page as markdown, with the example code (fetch it when you need a worked example): ${page.markdownUrl}` : "",
		siblings.length ? `On the same page: ${siblings.map((n) => `\`${n}\``).join(", ")}` : "",
		"",
		description,
	];
	if (framework === "vue" || framework === "both") out.push("", vueApi);
	if (framework === "react" || framework === "both") {
		out.push(
			"",
			c.react ||
				"**React** — no React table for this component; translate the Vue API mechanically (`v-model` → `value`/`onChange`, slots → `children` / render props). Call `get_setup` with `react` for the mapping table.",
		);
	}
	const shown = out.join("\n");
	const types = referencedTypes(shown);
	if (types.length) out.push("", `Types used here: ${types.map((t) => `\`${t}\``).join(", ")} — call \`get_types\` for their definitions.`);
	out.push("", "Use only the props, events and slots listed here; never guess one. Style with tokens (`get_tokens`), never raw values.");
	return out.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

export function getComponent(name: string, framework: Framework = "vue"): string {
	const d = getData();
	const r = resolveName(name);
	if (!r) return `No Ecosphere component, composable or page named "${name}". ${suggestions(name)}`;
	if (r.kind === "component") return componentMarkdown(r.entry, framework);
	if (r.kind === "composable") {
		const k = d.composables[r.name]!;
		const out = [`# ${k.name}`, "", versionLine(framework)];
		if (framework !== "react" && k.vue) out.push("", "## Vue", "", k.vue);
		if (framework !== "vue" && k.react) out.push("", "## React", "", k.react);
		return out.join("\n");
	}
	const p = r.page;
	if (p.kind === "component") {
		return [
			`# ${p.title}`,
			"",
			`This page documents ${p.components.length} components: ${p.components.map((n) => `\`${n}\``).join(", ")}. Call \`get_component\` with one of them.`,
			p.docsUrl ? `Docs: ${p.docsUrl}` : "",
			"",
			p.intro,
			"",
			...p.components.map((n) => `- \`${n}\` — ${d.components[n]!.summary}`),
		].join("\n");
	}
	return [p.body, "", p.markdownUrl ? `Markdown with examples: ${p.markdownUrl}` : ""].join("\n").trim();
}

// -------------------------------------------------------------------------------------------
// get_types
// -------------------------------------------------------------------------------------------
export function getTypes(name?: string): string {
	const d = getData();
	if (!name) {
		const byFile = new Map<string, string[]>();
		for (const t of Object.values(d.types)) byFile.set(t.file, [...(byFile.get(t.file) ?? []), t.name]);
		return [
			"# Ecosphere public types",
			"",
			"Exported from both `vue-ecosphere` and `react-ecosphere`. Call `get_types` with a name for its definition.",
			...[...byFile].flatMap(([file, names]) => ["", `## ${file}`, "", names.map((n) => `\`${n}\``).join(", ")]),
		].join("\n");
	}
	const wanted = name
		.split(/[,\s]+/)
		.filter(Boolean)
		.map((n) => d.types[n] ?? Object.values(d.types).find((t) => t.name.toLowerCase() === n.toLowerCase()));
	const found = wanted.filter((t) => t !== undefined);
	if (!found.length) {
		const near = Object.keys(d.types).filter((t) => t.toLowerCase().includes(name.toLowerCase()));
		return `No type named "${name}".${near.length ? ` Close: ${near.map((t) => `\`${t}\``).join(", ")}.` : " Call `get_types` with no name for the list."}`;
	}
	return found.map((t) => `## ${t.name} (${t.file})\n\n\`\`\`ts\n${t.code}\n\`\`\``).join("\n\n");
}

// -------------------------------------------------------------------------------------------
// get_tokens
// -------------------------------------------------------------------------------------------
const TOKEN_ALIASES: Record<string, string> = {
	color: "colour",
	colors: "colour",
	colours: "colour",
	palette: "colour",
	typography: "type",
	font: "type",
	fonts: "type",
	text: "type",
	space: "spacing",
	spaces: "spacing",
	gap: "spacing",
	layout: "spacing",
	radii: "radius",
	corner: "radius",
	corners: "radius",
	rounded: "radius",
	elevation: "shadow",
	shadows: "shadow",
	animation: "motion",
	transition: "motion",
	duration: "motion",
	easing: "motion",
	focus: "other",
};

function tokenTable(rows: TokenRow[]): string {
	const out: string[] = [];
	let header = "";
	for (const r of rows) {
		const h = r.header.join("|");
		if (h !== header) {
			header = h;
			out.push("", `| ${r.header.join(" | ")} |`, `| ${r.header.map(() => "---").join(" | ")} |`);
		}
		out.push(`| ${r.cells.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`);
	}
	return out.join("\n").trim();
}

export function getTokens(category?: string, query?: string): string {
	const t = getData().tokens;
	const key = category ? (TOKEN_ALIASES[slug(category)] ?? slug(category)) : undefined;
	if (key === "all") return getData().raw.tokens;
	const cats = key ? t.categories.filter((c) => c.key === key || c.key.startsWith(key)) : t.categories;
	if (key && !cats.length) {
		return `No token category "${category}". Categories: ${t.categories.map((c) => `\`${c.key}\``).join(", ")}, or \`all\`.`;
	}
	if (query) {
		const words = query.toLowerCase().split(/\s+/).filter(Boolean);
		const rows = cats.flatMap((c) => c.rows).filter((r) => words.every((w) => (r.token + " " + r.cells.join(" ")).toLowerCase().includes(w)));
		if (!rows.length) return `No token matches "${query}"${key ? ` in ${key}` : ""}. Categories: ${t.categories.map((c) => `\`${c.key}\` (${c.rows.length})`).join(", ")}.`;
		return [`# Tokens matching "${query}"`, "", "Use them as CSS custom properties: `var(--token)`.", "", tokenTable(rows)].join("\n");
	}
	if (key) return cats.map((c) => `# ${c.title} tokens\n\n${c.body}`).join("\n\n") + `\n\nUse them as \`var(--token)\`. ${t.intro.split("\n\n").slice(-1)[0]}`;
	return [
		"# Ecosphere design tokens",
		"",
		t.intro,
		"",
		"Categories (call `get_tokens` with one, or with `query` to filter, e.g. `query: \"accent\"`):",
		"",
		...t.categories.map((c) => `- \`${c.key}\` — ${c.title}, ${c.rows.length} tokens: ${c.rows.slice(0, 6).map((r) => `\`${r.token}\``).join(", ")}${c.rows.length > 6 ? ", …" : ""}`),
	].join("\n");
}

// -------------------------------------------------------------------------------------------
// get_design_rules
// -------------------------------------------------------------------------------------------
export function getDesignRules(topic?: string): string {
	const d = getData().design;
	const special: Record<string, () => string> = {
		rules: () => `# Ecosphere principles and rules\n\n${d.rules}`,
		"which-component": () => `# Which component for what\n\n${d.whichComponentMd}`,
		recipes: () => [`# Recipes`, "", d.recipesIntro, "", ...d.recipes.map((r) => `## ${r.title}\n\n${r.body}`)].join("\n"),
		icons: () => `# Icons\n\n${d.icons}`,
		"review-checklist": () => `# Review checklist\n\n${d.reviewChecklist}`,
		"when-ecosphere-lacks-something": () => `# When Ecosphere falls short\n\n${d.whenLacking}`,
		all: () => getData().raw.designGuide,
	};
	const topics = [...Object.keys(special), ...d.recipes.map((r) => `recipe:${r.key}`), ...d.sections.map((s) => s.key)];
	if (!topic) {
		const pick = (k: string) => d.sections.find((s) => s.key === k);
		return [
			"# Ecosphere design rules",
			"",
			d.rules,
			"",
			`## ${pick("rules-the-components-follow")?.title ?? "Rules the components follow"}`,
			"",
			pick("rules-the-components-follow")?.body ?? "",
			"",
			`## ${pick("content-fundamentals")?.title ?? "Content fundamentals"}`,
			"",
			pick("content-fundamentals")?.body ?? "",
			"",
			`More topics (call \`get_design_rules\` with one): ${topics.map((t) => `\`${t}\``).join(", ")}.`,
		].join("\n");
	}
	// The skill's own names for the same sections.
	const alias: Record<string, string> = { principles: "rules", "principles-and-rules": "rules", "before-you-ship": "review-checklist", "gaps-and-defects": "when-ecosphere-lacks-something" };
	const asked = slug(topic.replace(/^recipe:/i, ""));
	const k = alias[asked] ?? asked;
	if (special[k]) return special[k]!();
	const recipe = d.recipes.find((r) => r.key === k || r.key.startsWith(k));
	if (recipe && (topic.toLowerCase().startsWith("recipe") || !d.sections.some((s) => s.key === k))) return `# Recipe: ${recipe.title}\n\n${recipe.body}`;
	const section = d.sections.find((s) => s.key === k) ?? d.sections.find((s) => s.key.startsWith(k) || s.key.includes(k));
	if (section) return `# ${section.title}\n\n${section.body}`;
	const special2 = Object.keys(special).find((s) => s.startsWith(k));
	if (special2) return special[special2]!();
	return `No design topic "${topic}". Topics: ${topics.map((t) => `\`${t}\``).join(", ")}.`;
}

// -------------------------------------------------------------------------------------------
// get_setup
// -------------------------------------------------------------------------------------------
export function getSetup(framework: "vue" | "react" | "html" = "vue"): string {
	const d = getData();
	const s = d.setup;
	const docs = (p: string) => d.pages[p]?.docsUrl;
	if (framework === "html") {
		const conventions = d.design.sections.find((x) => x.key === "plain-html-conventions");
		const snippet = d.design.sections.find((x) => x.key === "idiomatic-build-snippet");
		return [
			"# Ecosphere in plain HTML (no framework)",
			"",
			s.plainHtml,
			conventions ? `\n## ${conventions.title}\n\n${conventions.body}` : "",
			snippet ? `\n## ${snippet.title}\n\n${snippet.body}` : "",
			"",
			"Each component's docs page shows its markup; `get_component` gives the URL.",
			"",
			"## Theming",
			"",
			s.theming,
		].join("\n");
	}
	const out = [`# Set up ${framework === "vue" ? d.meta.vue.package : (d.meta.react?.package ?? "react-ecosphere")}`, "", versionLine(framework), "", framework === "vue" ? s.vue : s.react, "", "## Theming", "", s.theming];
	if (framework === "react") out.push("", "## Reading the Vue-first docs in React", "", s.vueOrReact);
	out.push("", `Getting started: ${docs("getting-started") ?? "https://ecosphere.dev"}${framework === "react" && docs("react") ? ` · React guide: ${docs("react")}` : ""}`);
	out.push("", "Ecosphere is the only component system in an app that uses it: don't add another UI kit. Call `get_design_rules` for the rules.");
	return out.join("\n");
}

// -------------------------------------------------------------------------------------------
// get_migration_mapping
// -------------------------------------------------------------------------------------------
const SOURCE_ALIASES: Record<string, string> = {
	"ant-design-vue": "ant-design-vue",
	antdv: "ant-design-vue",
	"ant-design": "ant-design-vue",
	antd: "ant-design-vue",
	ant: "ant-design-vue",
	"ant-vue": "ant-design-vue",
	"ant-design-icons": "ant-design-icons",
	"ant-design-icons-vue": "ant-design-icons",
	"ant-icons": "ant-design-icons",
	icons: "ant-design-icons",
};

export function migrationSources(): string[] {
	return Object.keys(getData().migration.sources);
}

export function getMigrationMapping(from: string, component?: string): string {
	const d = getData();
	const key = slug(from.replace(/^@/, "").replace(/\//g, "-"));
	const source = SOURCE_ALIASES[key];
	if (!source) {
		const out = [
			`# Migrating from ${from} to Ecosphere`,
			"",
			`There is no curated one-to-one table for ${from} (curated: \`ant-design-vue\`, \`ant-design-icons\`). Map by need instead:`,
		];
		if (component) {
			out.push("", `## Closest Ecosphere matches for "${component}"`, "");
			for (const h of search(component, 5)) out.push(`- \`${h.name}\` (${h.kind}) — ${h.summary}`);
			out.push("", "Check the top match with `get_component` before writing any prop.");
		} else {
			out.push("", "## Which component for what", "", d.design.whichComponentMd, "", "## The migration workflow", "", d.migration.guide);
		}
		return out.join("\n");
	}
	const file = d.migration.sources[source]!;
	const react = key === "antd" || key === "ant-design";
	const note = react
		? "\n\nThe table is written for Ant Design Vue. Ant Design for React has the same component names (`<Modal>` = `a-modal`); write the Ecosphere side with react-ecosphere props (`get_setup` with `react` has the Vue → React prop mapping)."
		: "";
	if (component) {
		const q = component.toLowerCase().replace(/^<|\/?>$/g, "").replace(/^a-/, "");
		const rows = file.sections.flatMap((s) =>
			s.rows
				.filter((r) => r.keys.some((k) => k.toLowerCase().replace(/^a-/, "").replace(/[^a-z0-9.]/g, "") === q.replace(/[^a-z0-9.]/g, "")) || r.from.toLowerCase().includes(q))
				.map((r) => ({ ...r, section: s })),
		);
		if (!rows.length) {
			return `No row for "${component}" in the ${file.title} table.\n\n## Closest Ecosphere matches\n\n${search(component, 5)
				.map((h) => `- \`${h.name}\` — ${h.summary}`)
				.join("\n")}${note}`;
		}
		const header = rows[0]!.section.header;
		return [
			`# ${file.title}: ${component}`,
			"",
			`| ${header.join(" | ")} |`,
			`| ${header.map(() => "---").join(" | ")} |`,
			...rows.map((r) => `| ${[r.from, r.to, r.notes].slice(0, header.length).map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`),
			"",
			source === "ant-design-icons" ? "Use the name with `<EcoIcon name=\"…\" />` or a component's `icon` prop (without `ri-`)." : `Check every Eco prop with \`get_component\` before writing it.${note}`,
		].join("\n");
	}
	const out = [`# ${file.title}`, "", file.intro + note];
	for (const s of file.sections) {
		out.push("", s.title ? `## ${s.title}\n` : "", `| ${s.header.join(" | ")} |`, `| ${s.header.map(() => "---").join(" | ")} |`);
		for (const r of s.rows) out.push(`| ${[r.from, r.to, r.notes].slice(0, s.header.length).map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`);
	}
	for (const e of file.extra) out.push("", `## ${e.title}`, "", e.body);
	return out.join("\n");
}
