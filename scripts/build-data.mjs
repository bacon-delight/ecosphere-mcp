#!/usr/bin/env node
// Turns the Ecosphere skill's generated references (data/source/, fetched by fetch-data.mjs)
// into data/index.json, the one file the server reads. It only splits and indexes the
// markdown; every word it serves comes from the references as published.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "data", "source");
const REF = join(SRC, "ecosphere", "references");
const GUIDES = join(SRC, "ecosphere", "guides");
const MIG = join(SRC, "ecosphere-migrate", "references");
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

/** Remove YAML front matter. */
const stripFrontMatter = (md) => md.replace(/^---\n[\s\S]*?\n---\n/, "");

/** Remove HTML comments (the skill's `<!-- library:start -->` markers). */
const stripComments = (md) => md.replace(/<!--[\s\S]*?-->\n?/g, "");

/** Turn links to the skill's own files into plain text: a path means nothing to an MCP client. */
const unlinkFiles = (md) => md.replace(/\[([^\]]+)\]\((?![a-z]+:)[^)\s]+\)/gi, "$1");

/**
 * Split markdown into sections at headings of exactly `level` (code fences respected).
 * Returns [{ title, body }] where body excludes the heading line; text before the first
 * heading comes back with title "".
 */
export function splitSections(md, level) {
	const marker = "#".repeat(level) + " ";
	const out = [{ title: "", lines: [] }];
	let fence = false;
	for (const line of md.split("\n")) {
		if (/^\s*(```|~~~)/.test(line)) fence = !fence;
		if (!fence && line.startsWith(marker)) {
			out.push({ title: line.slice(marker.length).trim(), lines: [] });
			continue;
		}
		out[out.length - 1].lines.push(line);
	}
	return out.map((s) => ({ title: s.title, body: s.lines.join("\n").trim() }));
}

/** Parse a markdown table (the first one in `md`) into rows of cell strings. */
export function parseTable(md) {
	const rows = [];
	let header = null;
	for (const line of md.split("\n")) {
		if (!line.startsWith("|")) {
			if (header) break;
			continue;
		}
		// Split on pipes that are not escaped (`\|` appears inside type unions).
		const cells = line
			.replace(/^\||\|$/g, "")
			.split(/(?<!\\)\|/)
			.map((c) => c.trim().replace(/\\\|/g, "|"));
		if (!header) header = cells;
		else if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
		else rows.push(cells);
	}
	return { header: header ?? [], rows };
}

const slugify = (s) =>
	s
		.toLowerCase()
		.replace(/&/g, "and")
		.replace(/[`'"().,:/]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

const codeNames = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const firstParagraph = (md) => md.split(/\n\s*\n/).find((p) => p.trim() && !p.startsWith("**") && !p.startsWith("|"))?.trim() ?? "";

// ---------------------------------------------------------------------------------------------
// library.json, SKILL.md
// ---------------------------------------------------------------------------------------------
const library = JSON.parse(read(join(REF, "library.json")));
const source = JSON.parse(read(join(root, "data", "source.json")));
const skillMd = unlinkFiles(stripComments(stripFrontMatter(read(join(SRC, "ecosphere", "SKILL.md")))));
const skillSections = Object.fromEntries(splitSections(skillMd, 2).map((s) => [s.title, s.body]));
const need = (obj, key, where) => {
	if (obj[key] === undefined) throw new Error(`${where}: missing section "${key}"`);
	return obj[key];
};
/** The first of these `##` sections of SKILL.md that exists (its name changed between releases). */
const skillSection = (...titles) => titles.map((t) => skillSections[t]).find((s) => s !== undefined);
/**
 * A hand-written guide (guides/<name>.md) as { intro, sections }, or null in a skill release
 * that still keeps that material inside SKILL.md.
 */
function guide(name) {
	const file = join(GUIDES, `${name}.md`);
	if (!existsSync(file)) return null;
	const [head, ...sections] = splitSections(unlinkFiles(read(file)), 2);
	return { intro: head.body.replace(/^# .+\n/, "").trim(), sections: Object.fromEntries(sections.map((s) => [s.title, s.body])), list: sections };
}

// ---------------------------------------------------------------------------------------------
// Component pages (references/components/*.md)
// ---------------------------------------------------------------------------------------------
const pages = {};
const components = {};
for (const file of readdirSync(join(REF, "components")).filter((f) => f.endsWith(".md")).sort()) {
	const slug = basename(file, ".md");
	const md = read(join(REF, "components", file));
	const [head, ...sections] = splitSections(md, 2);
	const titleMatch = head.body.match(/^# (.+)$/m);
	const title = titleMatch ? titleMatch[1].replace(/\s*\(markup pattern\)\s*$/, "").trim() : slug;
	const meta = head.body.match(/^Group: (.+?) · Docs: (\S+)(?: · Components: (.+))?$/m);
	const pattern = /\(markup pattern\)/.test(titleMatch?.[1] ?? "");
	const intro = head.body
		.split("\n")
		.filter((l) => !l.startsWith("# ") && !l.startsWith("Group: ") && !l.startsWith("Live examples"))
		.join("\n")
		.trim();
	const page = {
		slug,
		title,
		group: meta ? meta[1] : pattern ? "Markup patterns" : "",
		kind: pattern ? "pattern" : sections.some((s) => /^Eco\w+$/.test(s.title)) ? "component" : "guide",
		docsUrl: meta ? meta[2] : null,
		markdownUrl: meta ? `${meta[2]}.md` : null,
		intro,
		components: [],
		body: md.trim(),
	};
	for (const s of sections) {
		if (!/^Eco\w+$/.test(s.title)) continue;
		const reactAt = s.body.search(/^\*\*React\*\*/m);
		const vue = (reactAt === -1 ? s.body : s.body.slice(0, reactAt)).trim();
		const react = reactAt === -1 ? "" : s.body.slice(reactAt).trim();
		const tableAfter = (label, text) => {
			const at = text.search(new RegExp(`^\\*\\*${label}\\*\\*`, "m"));
			return at === -1 ? [] : parseTable(text.slice(at)).rows;
		};
		const propName = (cell) => (codeNames(cell)[0] ?? cell).trim();
		page.components.push(s.title);
		components[s.title] = {
			name: s.title,
			page: slug,
			group: page.group,
			description: firstParagraph(vue),
			vue,
			react,
			props: tableAfter("Props", vue).map((r) => propName(r[0])),
			events: tableAfter("Events", vue).map((r) => propName(r[0])),
			slots: tableAfter("Slots", vue).map((r) => propName(r[0])),
			vModels: (vue.match(/^\*\*v-model:\*\* (.+)$/m)?.[1] ?? "")
				.split(/,\s*/)
				.map((x) => codeNames(x)[0])
				.filter((x) => x && x.startsWith("v-model")),
			reactProps: react ? parseTable(react).rows.map((r) => propName(r[0])) : [],
		};
	}
	pages[slug] = page;
}

// ---------------------------------------------------------------------------------------------
// The component index (references/components.md): groups, one-line summaries, guides
// ---------------------------------------------------------------------------------------------
const groups = [];
let current = null;
for (const line of read(join(REF, "components.md")).split("\n")) {
	const h = line.match(/^## (.+)$/);
	if (h) {
		current = { name: h[1].trim(), slug: slugify(h[1]), entries: [] };
		groups.push(current);
		continue;
	}
	if (!current || !line.startsWith("- ")) continue;
	const link = line.match(/→ \[[^\]]+\]\(([^)]+)\)\s*$/);
	const file = link ? link[1] : null;
	const named = line.match(/^- `([^`]+)`(?: \(([^)]+)\))?(?: — (.*?))?(?: → |$)/);
	const plain = line.match(/^- (.+?)(?: — (.*?))?(?: → |$)/);
	const entry = named
		? { name: named[1], summary: (named[3] ?? "").trim(), file }
		: { name: plain[1].trim(), summary: (plain[2] ?? "").trim(), file };
	entry.page = file && file.startsWith("components/") ? basename(file, ".md") : null;
	current.entries.push(entry);
	if (components[entry.name]) {
		components[entry.name].summary = entry.summary;
		components[entry.name].group = current.name;
	}
}
const componentGroups = groups.filter((g) => g.entries.some((e) => components[e.name]));
for (const c of Object.values(components)) c.summary ??= c.description.split(/(?<=\.)\s/)[0];
const missing = library.componentNames.filter((n) => !components[n]);
if (missing.length) throw new Error(`Components in library.json without a reference section: ${missing.join(", ")}`);

// ---------------------------------------------------------------------------------------------
// Composables (references/composables.md): Vue sections, then "React hooks" subsections
// ---------------------------------------------------------------------------------------------
const composables = {};
for (const s of splitSections(read(join(REF, "composables.md")), 2)) {
	if (/^use\w+$/.test(s.title)) composables[s.title] = { name: s.title, vue: s.body, react: "" };
	if (/^React hooks/.test(s.title)) {
		const [lead, ...hooks] = splitSections(s.body, 3);
		for (const h of hooks) {
			composables[h.title] ??= { name: h.title, vue: "", react: "" };
			composables[h.title].react = [lead.body, h.body].filter(Boolean).join("\n\n");
		}
	}
}

// ---------------------------------------------------------------------------------------------
// Types (references/types.md): one entry per exported declaration, with its doc comment
// ---------------------------------------------------------------------------------------------
const types = {};
for (const s of splitSections(read(join(REF, "types.md")), 2)) {
	if (!s.title) continue;
	for (const block of s.body.matchAll(/```ts\n([\s\S]*?)```/g)) {
		const lines = block[1].split("\n");
		const starts = [];
		lines.forEach((l, i) => {
			if (/^export (?:interface|type|const|function|enum|declare) /.test(l)) {
				let start = i;
				while (start > 0 && /^\s*(\/\*\*|\*|\*\/|\/\/)/.test(lines[start - 1])) start--;
				starts.push({ start, at: i });
			}
		});
		starts.forEach(({ start, at }, k) => {
			const end = k + 1 < starts.length ? starts[k + 1].start : lines.length;
			const name = lines[at].match(/^export (?:interface|type|const|function|enum|declare) (?:const |function )?(\w+)/)?.[1];
			if (!name) return;
			types[name] = { name, file: s.title, code: lines.slice(start, end).join("\n").trim() };
		});
	}
}

// ---------------------------------------------------------------------------------------------
// Tokens (references/tokens.md)
// ---------------------------------------------------------------------------------------------
const tokensMd = read(join(REF, "tokens.md"));
const [tokensHead, ...tokenSections] = splitSections(tokensMd, 2);
const tokenCategories = tokenSections.map((s) => {
	const title = s.title.replace(/\s*\(\d+\)\s*$/, "");
	const rows = [];
	for (const sub of splitSections(s.body, 3)) {
		for (const block of sub.body.split(/\n\s*\n/)) {
			const t = parseTable(block);
			if (!t.rows.length) continue;
			for (const r of t.rows) {
				// The token's own name: the first `--custom-property` in the row, else the first cell.
				const cssVar = r.flatMap(codeNames).find((c) => c.startsWith("--"));
				rows.push({
					token: cssVar ?? codeNames(r[0])[0] ?? r[0],
					section: sub.title || title,
					header: t.header,
					cells: r,
				});
			}
		}
	}
	return { key: slugify(title), title, body: s.body, rows };
});
const tokens = {
	intro: tokensHead.body.replace(/^# .+\n/, "").trim(),
	categories: tokenCategories,
};

// ---------------------------------------------------------------------------------------------
// Design guide (references/design-guide.md) and the skill's rules
// ---------------------------------------------------------------------------------------------
const guideMd = read(join(REF, "design-guide.md"));
const [guideHead, ...guideSections] = splitSections(guideMd, 2);
const designSections = [];
for (const s of guideSections) {
	const [lead, ...subs] = splitSections(s.body, 3);
	designSections.push({ key: slugify(s.title.replace(/\(.*\)/, "")), title: s.title, body: s.body });
	for (const sub of subs) {
		if (s.title.startsWith("Components (")) continue;
		designSections.push({ key: slugify(sub.title), title: `${s.title} › ${sub.title}`, body: sub.body, parent: slugify(s.title.replace(/\(.*\)/, "")) });
	}
	void lead;
}
// The rules come from SKILL.md itself. The component table and the recipes are in guides/, or,
// in older skill releases, in SKILL.md sections.
const whichGuide = guide("which-component");
const whichMd = whichGuide ? whichGuide.intro : need(skillSections, "Which component for what", "SKILL.md");
const whichTable = parseTable(whichMd);
const recipesGuide = guide("recipes");
// The guide's "Icons" section is served as the `icons` topic, not as a recipe.
const recipes = recipesGuide
	? [{ title: "", body: recipesGuide.intro }, ...recipesGuide.list.filter((s) => s.title !== "Icons")]
	: splitSections(need(skillSections, "Recipes", "SKILL.md"), 3);
const rules = skillSection("Principles and rules", "Rules");
if (rules === undefined) throw new Error('SKILL.md: missing section "Principles and rules" (or "Rules")');
const design = {
	intro: guideHead.body.replace(/^# .+\n/, "").trim(),
	rules,
	icons: skillSections["Icons"] ?? recipesGuide?.sections["Icons"] ?? "",
	whenLacking: skillSection("When Ecosphere lacks something", "Gaps and defects") ?? "",
	reviewChecklist: skillSection("Review checklist", "Before you ship") ?? "",
	whichComponent: whichTable.rows.map(([needCell, use]) => ({ need: needCell, components: codeNames(use).filter((n) => /^(Eco|use)\w+$/.test(n)), use })),
	whichComponentMd: whichMd.split("\n\nEvery name")[0].trim(),
	recipesIntro: recipes[0].body,
	recipes: recipes.slice(1).map((r) => ({ key: slugify(r.title), title: r.title, body: r.body })),
	sections: designSections,
};

// ---------------------------------------------------------------------------------------------
// Setup (guides/setup.md, or SKILL.md "Setup" and "Vue or React" in older skill releases)
// ---------------------------------------------------------------------------------------------
const setupGuide = guide("setup");
let setup;
if (setupGuide) {
	const s = setupGuide.sections;
	setup = {
		vue: need(s, "Vue", "guides/setup.md"),
		react: need(s, "React", "guides/setup.md"),
		theming: need(s, "Theming", "guides/setup.md"),
		plainHtml: need(s, "Plain HTML", "guides/setup.md"),
		vueOrReact: need(s, "Vue to React", "guides/setup.md"),
	};
} else {
	const s = Object.fromEntries(splitSections(need(skillSections, "Setup", "SKILL.md"), 3).map((x) => [x.title, x.body]));
	// "Both" held two paragraphs led by a bold label: theming, then plain HTML.
	const both = need(s, "Both", "SKILL.md Setup");
	const plainAt = both.search(/\*\*Plain HTML/);
	const unlabel = (text) => text.trim().replace(/^\*\*[^*]+\*\*\s*/, "").replace(/^./, (c) => c.toUpperCase());
	setup = {
		vue: need(s, "Vue", "SKILL.md Setup"),
		react: need(s, "React", "SKILL.md Setup"),
		theming: unlabel(plainAt === -1 ? both : both.slice(0, plainAt)),
		plainHtml: plainAt === -1 ? "" : unlabel(both.slice(plainAt)),
		vueOrReact: need(skillSections, "Vue or React", "SKILL.md"),
	};
}

// ---------------------------------------------------------------------------------------------
// Migration (ecosphere-migrate references)
// ---------------------------------------------------------------------------------------------
function mappingFile(path) {
	const md = read(path);
	const [head, ...sections] = splitSections(md, 2);
	const title = head.body.match(/^# (.+)$/m)?.[1] ?? basename(path, ".md");
	const intro = head.body.replace(/^# .+\n/, "");
	const parsed = [];
	const extra = [];
	const tables = sections.length ? sections : [{ title: "", body: intro }];
	for (const s of tables) {
		const t = parseTable(s.body);
		if (t.rows.length) {
			parsed.push({
				title: s.title,
				header: t.header,
				rows: t.rows.map((r) => ({ from: r[0], to: r[1], notes: r[2] ?? "", keys: codeNames(r[0]).length ? codeNames(r[0]) : [r[0]] })),
			});
		} else if (s.title) extra.push({ title: s.title, body: s.body });
	}
	return { title, intro: intro.split("\n|")[0].trim(), sections: parsed, extra };
}
const migrateSkill = stripFrontMatter(read(join(SRC, "ecosphere-migrate", "SKILL.md")));
const migration = {
	guide: migrateSkill.trim(),
	sources: {
		"ant-design-vue": mappingFile(join(MIG, "ant-design-vue.md")),
		"ant-design-icons": mappingFile(join(MIG, "icons.md")),
	},
};

// ---------------------------------------------------------------------------------------------
const index = {
	meta: {
		skillRelease: source.skill.release,
		skillUrl: source.skill.url,
		vue: { package: library.package, version: library.version, tag: library.tag, source: library.source },
		react: library.react ? { package: library.react.package, version: library.react.version, tag: library.react.tag, source: library.react.source } : null,
		componentCount: Object.keys(components).length,
	},
	groups: componentGroups.map((g) => ({ name: g.name, slug: g.slug, components: g.entries.filter((e) => components[e.name]).map((e) => e.name) })),
	guides: groups
		.filter((g) => !componentGroups.includes(g))
		.flatMap((g) => g.entries.map((e) => ({ ...e, group: g.name })))
		.filter((e) => e.page && pages[e.page]),
	components,
	pages,
	composables,
	types,
	tokens,
	design,
	setup,
	migration,
	raw: {
		components: read(join(REF, "components.md")),
		tokens: tokensMd,
		designGuide: guideMd,
		types: read(join(REF, "types.md")),
		composables: read(join(REF, "composables.md")),
	},
};
writeFileSync(join(root, "data", "index.json"), JSON.stringify(index) + "\n");
console.log(
	`data/index.json: ${Object.keys(components).length} components, ${Object.keys(pages).length} pages, ` +
		`${Object.keys(types).length} types, ${tokenCategories.reduce((n, c) => n + c.rows.length, 0)} tokens, ` +
		`${Object.keys(composables).length} composables (skill ${source.skill.release}, vue-ecosphere ${library.version}` +
		`${library.react ? `, react-ecosphere ${library.react.version}` : ""}).`,
);
