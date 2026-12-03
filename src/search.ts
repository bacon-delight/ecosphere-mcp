// Free-text search over the bundled Ecosphere data: "a modal with a confirm button" → EcoDialog.
// Ranks components, composables and markup patterns on their names, summaries, the skill's
// "which component for what" table, the Ant Design mapping, and a small vocabulary of the names
// other UI kits use for the same things.
import { getData } from "./data.js";

export interface SearchHit {
	name: string;
	kind: "component" | "composable" | "pattern" | "guide";
	group: string;
	summary: string;
	page: string | null;
	docsUrl: string | null;
	score: number;
}

/** What other kits (MUI, Ant, Vuetify, Chakra, shadcn…) call things, mapped to Ecosphere words. */
const SYNONYMS: Record<string, string[]> = {
	modal: ["dialog"],
	popup: ["dialog", "menu"],
	lightbox: ["dialog"],
	dropdown: ["select", "menu"],
	combobox: ["select", "search"],
	autocomplete: ["select", "search"],
	typeahead: ["search", "select"],
	picker: ["select"],
	listbox: ["select"],
	toggle: ["switch"],
	snackbar: ["toast"],
	notification: ["toast", "notifications"],
	message: ["toast", "thread"],
	alert: ["notice", "toast", "confirm"],
	banner: ["notice", "hero"],
	callout: ["notice"],
	accordion: ["disclosure"],
	collapse: ["disclosure"],
	collapsible: ["disclosure"],
	expander: ["disclosure"],
	stepper: ["progress", "steps"],
	wizard: ["progress", "steps"],
	datagrid: ["data", "table"],
	grid: ["table", "page"],
	spreadsheet: ["data", "table"],
	chip: ["tag", "filter", "pills"],
	pill: ["tag", "pills", "badge"],
	loader: ["spinner", "skeleton", "loading"],
	loading: ["spinner", "skeleton", "loading"],
	shimmer: ["skeleton"],
	placeholder: ["skeleton", "placeholder"],
	progress: ["meter", "progress"],
	gauge: ["meter"],
	sidebar: ["app", "shell", "nav"],
	sidenav: ["app", "shell", "nav"],
	navbar: ["app", "shell", "masthead"],
	topbar: ["app", "shell"],
	layout: ["app", "shell", "page", "grid"],
	header: ["page", "header", "masthead"],
	breadcrumb: ["app", "shell", "link"],
	breadcrumbs: ["app", "shell", "link"],
	popover: ["menu", "tooltip"],
	hint: ["tooltip"],
	sheet: ["drawer"],
	offcanvas: ["drawer"],
	panel: ["drawer", "card"],
	flyout: ["drawer", "menu"],
	input: ["text", "field"],
	textbox: ["text", "field"],
	textfield: ["text", "field"],
	multiline: ["textarea"],
	radio: ["select", "segmented"],
	buttongroup: ["segmented"],
	calendar: ["date", "picker", "timetable"],
	datepicker: ["date", "picker"],
	timepicker: ["time", "picker"],
	upload: ["file", "upload"],
	dropzone: ["file", "upload"],
	attachment: ["file", "upload"],
	rating: ["score"],
	metric: ["kpi", "stat", "statistics"],
	statistic: ["kpi", "stat", "statistics"],
	kpi: ["kpi", "stat"],
	graph: ["chart"],
	plot: ["chart"],
	sparkline: ["line", "chart"],
	histogram: ["bar", "chart"],
	tree: ["tree", "view", "table"],
	treeview: ["tree", "view"],
	chat: ["thread", "composer"],
	comment: ["thread", "composer"],
	conversation: ["thread"],
	editor: ["composer", "textarea"],
	activity: ["timeline"],
	history: ["timeline"],
	feed: ["timeline"],
	schedule: ["timetable"],
	scheduler: ["timetable"],
	otp: ["otp", "field"],
	pin: ["otp", "field"],
	verification: ["otp"],
	telephone: ["phone"],
	numeric: ["number"],
	status: ["badge", "tag", "score"],
	label: ["badge", "tag"],
	tile: ["card"],
	separator: ["divider"],
	hr: ["divider"],
	pager: ["pagination"],
	paginator: ["pagination"],
	description: ["key", "value"],
	properties: ["key", "value"],
	details: ["key", "value", "disclosure"],
	listitem: ["list", "row"],
	empty: ["empty", "state"],
	error: ["notice", "empty", "toast"],
	confirmation: ["confirm", "dialog"],
	pricing: ["plan", "card"],
	price: ["plan", "card"],
	tabs: ["tabs"],
	tab: ["tabs"],
	filter: ["filter", "chips"],
	facet: ["filter", "chips"],
	icon: ["icon"],
	link: ["link"],
	anchor: ["link"],
	user: ["avatar"],
	profile: ["avatar"],
	checkbox: ["checkbox"],
	check: ["checkbox", "checklist"],
	switcher: ["cycle", "select", "segmented"],
	landing: ["hero", "aurora", "background"],
	background: ["aurora", "background"],
	gradient: ["aurora", "hero"],
};

const STOP = new Set(
	"a an and are as at be by component components eco ecosphere for from i in into is it me my need of on or show shows that the this to use want way what which with ui".split(" "),
);

/** Lowercase words; camelCase and kebab-case split; light plural folding. */
export function tokenize(text: string): string[] {
	return text
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean)
		.map((w) => (w.length > 4 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

interface Doc {
	hit: Omit<SearchHit, "score">;
	fields: { weight: number; words: Set<string> }[];
	phrase: string;
}

let synonymMap: Map<string, string[]> | undefined;
/** SYNONYMS keyed the way query words are tokenized (so "properties" is found as "property"). */
function synonyms(): Map<string, string[]> {
	synonymMap ??= new Map(Object.entries(SYNONYMS).map(([k, v]) => [tokenize(k)[0] ?? k, v]));
	return synonymMap;
}

let docs: Doc[] | undefined;
let idf: Map<string, number> | undefined;

function buildIndex(): Doc[] {
	const d = getData();
	const needs = new Map<string, string[]>();
	for (const row of d.design.whichComponent) for (const c of row.components) needs.set(c, [...(needs.get(c) ?? []), row.need]);
	const antNames = new Map<string, string[]>();
	for (const s of d.migration.sources["ant-design-vue"]?.sections ?? []) {
		for (const row of s.rows) {
			for (const target of row.to.match(/\b(Eco\w+|use\w+)\b/g) ?? []) {
				antNames.set(target, [...(antNames.get(target) ?? []), ...row.keys.map((k) => k.replace(/^a-/, ""))]);
			}
		}
	}
	const set = (...texts: (string | undefined)[]) => new Set(texts.flatMap((t) => (t ? tokenize(t) : [])));
	const out: Doc[] = [];
	for (const c of Object.values(d.components)) {
		const page = d.pages[c.page];
		const bare = c.name.replace(/^Eco/, "");
		out.push({
			hit: { name: c.name, kind: "component", group: c.group, summary: c.summary, page: c.page, docsUrl: page?.docsUrl ?? null },
			phrase: tokenize(bare).join(" "),
			fields: [
				{ weight: 6, words: set(bare, bare.toLowerCase()) },
				{ weight: 4, words: set(page?.title) },
				{ weight: 3, words: set(c.summary, ...(needs.get(c.name) ?? []), ...(antNames.get(c.name) ?? [])) },
				{ weight: 1.5, words: set(c.group) },
				{ weight: 1, words: set(c.description, page?.intro) },
				{ weight: 0.5, words: set(...c.props, ...c.events, ...c.slots) },
			],
		});
	}
	for (const k of Object.values(d.composables)) {
		const bare = k.name.replace(/^use/, "");
		out.push({
			hit: { name: k.name, kind: "composable", group: "Composables and helpers", summary: k.vue.split("\n").find((l) => l.trim() && !l.startsWith("```"))?.trim() ?? "", page: null, docsUrl: null },
			phrase: tokenize(bare).join(" "),
			fields: [
				{ weight: 5, words: set(bare, k.name) },
				{ weight: 3, words: set(...(needs.get(k.name) ?? []), ...(antNames.get(k.name) ?? [])) },
				{ weight: 1, words: set(k.vue.slice(0, 600)) },
			],
		});
	}
	for (const p of Object.values(d.pages)) {
		if (p.kind === "component") continue;
		out.push({
			hit: { name: p.title, kind: p.kind, group: p.group, summary: p.intro.split("\n\n")[0] ?? "", page: p.slug, docsUrl: p.docsUrl },
			phrase: tokenize(p.title).join(" "),
			fields: [
				{ weight: 4, words: set(p.title, p.slug) },
				{ weight: 1, words: set(p.intro) },
			],
		});
	}
	return out;
}

function ensureIndex(): Doc[] {
	if (!docs) {
		docs = buildIndex();
		const df = new Map<string, number>();
		for (const doc of docs) {
			const all = new Set(doc.fields.flatMap((f) => [...f.words]));
			for (const w of all) df.set(w, (df.get(w) ?? 0) + 1);
		}
		idf = new Map([...df].map(([w, n]) => [w, Math.log(1 + docs!.length / n)]));
	}
	return docs;
}

/** Rank components, composables and patterns for a free-text need. */
export function search(query: string, limit = 8): SearchHit[] {
	const index = ensureIndex();
	const joined = query.toLowerCase().replace(/\b(data|button|side|tree|text|date|time|key)[\s-]+(grid|group|panel|view|area|picker|value)\b/g, (_, a: string, b: string) =>
		a === "side" && b === "panel" ? "offcanvas" : a === "key" && b === "value" ? "properties" : `${a}${b}`,
	);
	const words = tokenize(joined).filter((w) => !STOP.has(w));
	if (!words.length) return [];
	const terms = new Map<string, number>();
	for (const w of words) {
		terms.set(w, Math.max(terms.get(w) ?? 0, 1));
		for (const s of synonyms().get(w) ?? []) for (const t of tokenize(s)) terms.set(t, Math.max(terms.get(t) ?? 0, 0.8));
	}
	const phrase = words.join(" ");
	const hits: SearchHit[] = [];
	for (const doc of index) {
		let score = 0;
		for (const [term, boost] of terms) {
			let best = 0;
			for (const f of doc.fields) if (f.words.has(term)) best = Math.max(best, f.weight);
			// A term matching several fields counts once, at its best field, plus a little.
			const extra = doc.fields.filter((f) => f.words.has(term)).length - 1;
			if (best) score += boost * (best + 0.25 * extra) * (idf!.get(term) ?? 1);
		}
		if (score && doc.phrase && (phrase === doc.phrase || phrase.includes(doc.phrase))) score *= 1.5;
		if (score > 0) hits.push({ ...doc.hit, score: Math.round(score * 10) / 10 });
	}
	return hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}
