#!/usr/bin/env node
// Bumps the server's version in every place it is recorded: package.json, package-lock.json and
// server.json (top level and the npm package), and adds a CHANGELOG entry.
//
//   node scripts/bump-version.mjs patch|minor|major|<x.y.z> ["changelog line"]
//
// Prints the new version (and writes `version=` to $GITHUB_OUTPUT in GitHub Actions).
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [kind = "patch", note] = process.argv.slice(2);
const readJson = (f) => JSON.parse(readFileSync(join(root, f), "utf8"));
const writeJson = (f, v, indent) => writeFileSync(join(root, f), JSON.stringify(v, null, indent) + "\n");

const pkg = readJson("package.json");
const [major, minor, patch] = pkg.version.split("-")[0].split(".").map(Number);
const next =
	kind === "major" ? `${major + 1}.0.0` : kind === "minor" ? `${major}.${minor + 1}.0` : kind === "patch" ? `${major}.${minor}.${patch + 1}` : kind;
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(next)) throw new Error(`Not a version: ${next}`);

pkg.version = next;
writeJson("package.json", pkg, "\t");

const lock = readJson("package-lock.json");
lock.version = next;
if (lock.packages?.[""]) lock.packages[""].version = next;
writeJson("package-lock.json", lock, "\t");

const server = readJson("server.json");
server.version = next;
for (const p of server.packages ?? []) if (p.identifier === pkg.name) p.version = next;
writeJson("server.json", server, "\t");

if (note) {
	const file = join(root, "CHANGELOG.md");
	const text = readFileSync(file, "utf8");
	const at = text.indexOf("\n## ");
	const entry = `\n## ${next}\n\n- ${note}\n`;
	writeFileSync(file, at === -1 ? text + entry : text.slice(0, at) + entry + text.slice(at));
}

console.log(next);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${next}\n`);
