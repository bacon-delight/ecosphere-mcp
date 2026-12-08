// The bundled Ecosphere data: data/index.json, built by scripts/build-data.mjs from the
// Ecosphere skill's generated references. Read once, from the package itself; no network.
import { readFileSync } from "node:fs";

export interface ComponentEntry {
	name: string;
	page: string;
	group: string;
	summary: string;
	description: string;
	vue: string;
	react: string;
	props: string[];
	events: string[];
	slots: string[];
	vModels: string[];
	reactProps: string[];
}

export interface PageEntry {
	slug: string;
	title: string;
	group: string;
	kind: "component" | "guide" | "pattern";
	docsUrl: string | null;
	markdownUrl: string | null;
	intro: string;
	components: string[];
	body: string;
}

export interface TokenRow {
	token: string;
	section: string;
	header: string[];
	cells: string[];
}

export interface TokenCategory {
	key: string;
	title: string;
	body: string;
	rows: TokenRow[];
}

export interface DesignSection {
	key: string;
	title: string;
	body: string;
	parent?: string;
}

export interface MappingRow {
	from: string;
	to: string;
	notes: string;
	keys: string[];
}

export interface MappingFile {
	title: string;
	intro: string;
	sections: { title: string; header: string[]; rows: MappingRow[] }[];
	extra: { title: string; body: string }[];
}

export interface EcosphereData {
	meta: {
		skillRelease: string;
		skillUrl: string;
		vue: { package: string; version: string; tag: string; source: string };
		react: { package: string; version: string; tag: string; source: string } | null;
		componentCount: number;
	};
	groups: { name: string; slug: string; components: string[] }[];
	guides: { name: string; summary: string; page: string; group: string }[];
	components: Record<string, ComponentEntry>;
	pages: Record<string, PageEntry>;
	composables: Record<string, { name: string; vue: string; react: string }>;
	types: Record<string, { name: string; file: string; code: string }>;
	tokens: { intro: string; categories: TokenCategory[] };
	design: {
		intro: string;
		rules: string;
		icons: string;
		whenLacking: string;
		reviewChecklist: string;
		whichComponent: { need: string; components: string[]; use: string }[];
		whichComponentMd: string;
		recipesIntro: string;
		recipes: { key: string; title: string; body: string }[];
		sections: DesignSection[];
	};
	setup: { vue: string; react: string; theming: string; plainHtml: string; vueOrReact: string };
	migration: { guide: string; sources: Record<string, MappingFile> };
	raw: { components: string; tokens: string; designGuide: string; types: string; composables: string };
}

let cached: EcosphereData | undefined;

/** The bundled index, loaded on first use. */
export function getData(): EcosphereData {
	cached ??= JSON.parse(readFileSync(new URL("../data/index.json", import.meta.url), "utf8")) as EcosphereData;
	return cached;
}

/** Package version of this server, from its package.json. */
export function serverVersion(): string {
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
	return pkg.version;
}
