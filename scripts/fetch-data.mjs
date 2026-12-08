#!/usr/bin/env node
// Pulls the generated Ecosphere references from a GitHub release of the Ecosphere skill
// (bacon-delight/ecosphere-skill) into data/source/. Nothing here is written by hand: the skill
// regenerates its references from every vue-ecosphere / react-ecosphere release, and this
// script copies them as they are.
//
//   node scripts/fetch-data.mjs             # the latest skill release
//   node scripts/fetch-data.mjs --tag v1.3.8
//
// Writes data/source/{ecosphere,ecosphere-migrate}/… and data/source.json. Set GITHUB_TOKEN to
// avoid the anonymous API rate limit. In GitHub Actions it also writes `tag=` to $GITHUB_OUTPUT.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "bacon-delight/ecosphere-skill";
// `keep` must be in the archive; `optional` is copied when it is there. guides/ holds the skill's
// hand-written setup, recipes and component table; older releases had them inside SKILL.md.
const ASSETS = [
	{ zip: "ecosphere-skill.zip", dir: "ecosphere", keep: ["SKILL.md", "references"], optional: ["guides"] },
	{ zip: "ecosphere-migrate-skill.zip", dir: "ecosphere-migrate", keep: ["SKILL.md", "references"] },
];

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "data");
const sourceDir = join(dataDir, "source");

function arg(name) {
	const i = process.argv.indexOf(name);
	return i === -1 ? undefined : process.argv[i + 1];
}

function headers() {
	const h = { "User-Agent": "ecosphere-mcp-build", Accept: "application/vnd.github+json" };
	if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
	return h;
}

async function resolveTag(requested) {
	if (requested) return requested.startsWith("v") ? requested : `v${requested}`;
	const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: headers() });
	if (!res.ok) throw new Error(`Could not read the latest release of ${REPO}: HTTP ${res.status}`);
	const body = await res.json();
	return body.tag_name;
}

async function download(url, to) {
	const res = await fetch(url, { headers: { "User-Agent": "ecosphere-mcp-build" }, redirect: "follow" });
	if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
	writeFileSync(to, Buffer.from(await res.arrayBuffer()));
}

function listFiles(dir) {
	return readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((e) => e.isFile())
		.map((e) => join(e.parentPath ?? e.path, e.name));
}

const tag = await resolveTag(arg("--tag"));
const work = mkdtempSync(join(tmpdir(), "ecosphere-mcp-data-"));
try {
	const staged = join(work, "staged");
	for (const asset of ASSETS) {
		const zip = join(work, asset.zip);
		const url = `https://github.com/${REPO}/releases/download/${tag}/${asset.zip}`;
		await download(url, zip);
		const out = join(work, asset.dir + "-unzipped");
		execFileSync("unzip", ["-q", "-o", zip, "-d", out]);
		// Only take what the archive is expected to hold, and nothing that escapes it.
		for (const file of listFiles(out)) {
			const rel = relative(out, file);
			if (rel.startsWith("..") || !rel.startsWith(asset.dir + "/")) {
				throw new Error(`Unexpected path in ${asset.zip}: ${rel}`);
			}
		}
		for (const part of [...asset.keep, ...(asset.optional ?? [])]) {
			const from = join(out, asset.dir, part);
			if (!existsSync(from)) {
				if (asset.keep.includes(part)) throw new Error(`${asset.zip} has no ${asset.dir}/${part}`);
				continue;
			}
			cpSync(from, join(staged, asset.dir, part), { recursive: true });
		}
	}
	rmSync(sourceDir, { recursive: true, force: true });
	cpSync(staged, sourceDir, { recursive: true });
	writeFileSync(
		join(dataDir, "source.json"),
		JSON.stringify(
			{
				skill: { repository: `https://github.com/${REPO}`, release: tag, url: `https://github.com/${REPO}/releases/tag/${tag}` },
				assets: ASSETS.map((a) => a.zip),
			},
			null,
			"\t",
		) + "\n",
	);
	const count = listFiles(sourceDir).length;
	console.log(`Fetched ${count} files from ${REPO} ${tag} into data/source/.`);
	if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `tag=${tag}\n`);
} finally {
	rmSync(work, { recursive: true, force: true });
}
