#!/usr/bin/env node
/**
 * Builds public/: the page, llms.txt, the skill as a zip, the sample report and the app of the shared pages;
 * and src/gen/meta.js, the texts of those pages for the Worker.
 * Usage: node scripts/site.mjs [folder of the skill]   (default: ../token-usage-report)
 * TEMPLATE=<file> takes another report template than assets/template.html of the skill (not for the zip).
 * The pictures (site/img/) and the sample report show the made-up data in dev/fixtures/medium.json.
 */
import { build } from "esbuild";
import { marked } from "marked";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "..");
const skill = resolve(process.argv[2] ?? join(root, "../token-usage-report"));
const site = join(root, "site"), out = join(root, "public");
const BASE = "https://2026tokenworld.lightsoft.dev";
const read = (...path) => readFileSync(join(...path), "utf8");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "demo"), { recursive: true });

// The skill, without its development files. The same files give the same zip, byte for byte.
const tmp = mkdtempSync(join(tmpdir(), "token-usage-site-"));
const pack = join(tmp, "token-usage-report");
mkdirSync(pack);
for (const name of ["SKILL.md", "README.md", "README.ko.md", "LICENSE", "assets", "scripts"]) cpSync(join(skill, name), join(pack, name), { recursive: true, preserveTimestamps: true, filter: (from) => !/[/\\](tests|\.DS_Store)$/.test(from) });
execFileSync("zip", ["-qrXD", join(out, "token-usage-report.zip"), "token-usage-report"], { cwd: tmp });
for (const file of readdirSync(pack, { recursive: true, withFileTypes: true })) {
  if (file.isFile() && /\/Users\/|\/home\/[a-z]/.test(read(file.parentPath, file.name))) throw new Error(`A path of this computer is in ${file.name}`);
}
rmSync(tmp, { recursive: true });
const zip = readFileSync(join(out, "token-usage-report.zip"));
const vars = {
  BASE,
  SHA256: createHash("sha256").update(zip).digest("hex"),
  SIZE: `${(zip.length / 1e6).toFixed(1)} MB`,
};
const fill = (text) => text.replace(/\{\{(\w+)\}\}/g, (_, key) => { if (!(key in vars)) throw new Error(`unknown {{${key}}}`); return vars[key]; });

// The sample report: made-up data and no ranking address, so nothing can be sent from it.
const sample = JSON.parse(read(skill, "dev/fixtures/medium.json"));
sample.ranking = { url: "" };
const template = read(resolve(process.env.TEMPLATE ?? join(skill, "assets/template.html")));
if (template.split("__REPORT_DATA__").length !== 2) throw new Error("The template has no single place for the data.");
writeFileSync(join(out, "demo/report.html"), template.replace("__REPORT_DATA__", () => JSON.stringify(sample).replace(/</g, "\\u003c")));
writeFileSync(join(out, "demo/index.html"), read(site, "demo.html"));

// The app of the shared pages: the same template, taken apart. The address changes with the content, so it can be cached for ever.
const between = (open, close) => {
  const parts = template.split(open), end = parts[1]?.indexOf(close);
  if (parts.length !== 2 || end === -1) throw new Error(`The template has no single ${open} … ${close}`);
  return parts[1].slice(0, end);
};
const css = between("<style>", "</style>");
const notices = between("</script>\n<!--", "-->\n</body>");
const js = `${between('__REPORT_DATA__</script>\n<script>', "</script>")}\n/*${notices.replaceAll("*/", "* /")}*/\n`;
const app = `/app/${createHash("sha256").update(css).update(js).digest("hex").slice(0, 12)}`;
mkdirSync(join(out, app), { recursive: true });
writeFileSync(join(out, app, "app.css"), css);
writeFileSync(join(out, app, "app.js"), js);
const APP = { css: `${app}/app.css`, js: `${app}/app.js`, nodes: between("<body>", '<script type="application/json"').trim() };

// The texts of the shared pages: the code of the report, with only the sentences it needs of the fourteen languages.
const load = (path) => import(pathToFileURL(join(skill, "dev/src", path)));
const { META_KEYS } = await load("web/meta.js"), { TABLES } = await load("i18n/tables.gen.js");
const tables = Object.fromEntries(Object.entries(TABLES).map(([lang, table]) => [lang, Object.fromEntries(Object.entries(table).filter(([key]) => META_KEYS.test(key)))]));
await build({
  stdin: { contents: `export * from "./web/meta.js";\nexport const APP = ${JSON.stringify(APP)};`, resolveDir: join(skill, "dev/src") },
  bundle: true, format: "esm", target: "es2024", charset: "utf8", banner: { js: "// Made by scripts/site.mjs. Do not edit." },
  plugins: [{ name: "tables", setup: (b) => b.onLoad({ filter: /[/\\]tables\.gen\.js$/ }, () => ({ contents: `export const TABLES = ${JSON.stringify(tables)};` })) }],
  outfile: join(root, "src/gen/meta.js"), logLevel: "warning",
});

writeFileSync(join(out, "index.html"), fill(read(site, "index.html")));
writeFileSync(join(out, "en.html"), fill(read(site, "en.html")));
writeFileSync(join(out, "llms.txt"), fill(read(site, "llms.txt")));
writeFileSync(join(out, "readme.md"), read(skill, "README.md"));
writeFileSync(join(out, "readme.ko.md"), read(skill, "README.ko.md"));
const privacy = read(root, "PRIVACY.md");
writeFileSync(join(out, "privacy.md"), privacy);
// The same text for people: /privacy in Korean, /en/privacy in English.
const [, about, ko, en] = /^# [^\n]+\n([^]*?)\n## 한국어\n([^]*?)\n## English\n([^]*)$/.exec(privacy);
mkdirSync(join(out, "en"), { recursive: true });
for (const [file, lang, title, text, home, other] of [
  ["privacy.html", "ko", "개인정보 안내", ko, ["/", "토큰 보이저"], ["/en/privacy", "en", "English"]],
  ["en/privacy.html", "en", "Privacy", en, ["/en", "Token Voyage"], ["/privacy", "ko", "한국어"]],
]) {
  const body = marked.parse(`${about}\n${text.replace(/^###/gm, "##")}`, { gfm: true }).replaceAll("<table>", '<div class="table"><table>').replaceAll("</table>", "</table></div>");
  writeFileSync(join(out, file), `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${home[1]}</title>
<meta name="theme-color" content="#05060a">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header><strong><a href="${home[0]}">${home[1]}</a></strong><nav><a href="${other[0]}" lang="${other[1]}" hreflang="${other[1]}">${other[2]}</a></nav></header>
<main class="text">
<h1>${title}</h1>
${body}</main>
</body>
</html>
`);
}
for (const name of ["style.css", "page.css", "copy.js", "demo.js", "favicon.svg", "favicon.ico", "apple-touch-icon.png", "_headers", "_redirects"]) cpSync(join(site, name), join(out, name));
for (const name of ["img", "hero"]) cpSync(join(site, name), join(out, name), { recursive: true }); // site/hero/ is made by scripts/hero.mjs
await build({ entryPoints: [join(site, "hero.js")], bundle: true, minify: true, format: "iife", target: "es2022", charset: "utf8", outfile: join(out, "hero.js"), logLevel: "warning" });
if (existsSync(join(root, "og"))) cpSync(join(root, "og"), join(out, "og"), { recursive: true }); // scenes for src/og.ts

for (const file of readdirSync(out, { recursive: true })) if (!file.startsWith("og") && statSync(join(out, file)).isFile()) console.log(`${String(statSync(join(out, file)).size).padStart(9)}  ${file}`);
console.log(`SHA-256 of the zip: ${vars.SHA256}`);
