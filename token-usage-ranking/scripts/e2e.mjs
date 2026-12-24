#!/usr/bin/env node
/** Runs the real Worker in a throw-away local `wrangler dev` and walks through the API once. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TRIPS } from "../site/hero-path.js";

const cwd = join(import.meta.dirname, "..");
const sample = JSON.parse(readFileSync(join(cwd, "../token-usage-report/dev/fixtures/medium.json"), "utf8"));
const sampleTotal = Object.values(sample.days).flatMap((agents) => Object.values(agents).flat()).reduce((sum, row) => sum + row.i + row.o + row.w + row.r, 0);
const wrangler = join(cwd, "node_modules/.bin/wrangler");
const state = mkdtempSync(join(tmpdir(), "token-usage-ranking-"));
const env = { ...process.env, CI: "true" };

const port = await new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const base = `http://127.0.0.1:${port}`;

function d1(...args) {
  const run = spawnSync(wrangler, ["d1", ...args, "--local", "--persist-to", state], { cwd, env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return run.stdout;
}
const query = (sql) => JSON.parse(d1("execute", "token-usage-ranking", "--json", "--command", sql))[0].results;

let address = 0;
async function call(method, path, { body, bearer } = {}) {
  const headers = { "CF-Connecting-IP": `203.0.113.${++address}` };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  const response = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

/** An address in a page, on the local server: the live one is never asked. */
const at = (address) => base + address.slice(new URL(address).origin.length);

const plain = (text) => text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[name]);
/** The attributes of every tag of a kind. */
const tagsOf = (text, tag) => [...text.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, "g"))].map(([, rest]) => Object.fromEntries([...rest.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, plain(value)])));

/** A page of the Worker the way a chat app reads it. */
async function sharedPage(path) {
  const response = await fetch(base + path), text = await response.text();
  assert.equal(response.status, 200, path);
  assert.match(response.headers.get("Content-Security-Policy"), /^default-src 'none'; /);
  const metas = tagsOf(text, "meta").filter((tag) => tag.content).map((tag) => [tag.property ?? tag.name, tag.content]);
  assert.equal(new Set(metas.map(([name]) => name)).size, metas.length, "a meta tag is there twice");
  return {
    title: plain(/<title>([^<]*)<\/title>/.exec(text)[1]),
    meta: Object.fromEntries(metas),
    files: [...tagsOf(text, "link"), ...tagsOf(text, "script")].map((tag) => tag.href ?? tag.src).filter(Boolean),
    data: JSON.parse(/<script type="application\/json" id="data">([^<]*)</.exec(text)[1]),
  };
}

/** A JPEG of 1200 × 630, by its frame header. */
async function checkPicture(address) {
  const response = await fetch(at(address), { redirect: "manual" });
  assert.deepEqual([response.status, response.headers.get("Content-Type")], [200, "image/jpeg"], address);
  const bytes = Buffer.from(await response.arrayBuffer());
  let i = 2;
  while (bytes[i] === 0xff && !(bytes[i + 1] >= 0xc0 && bytes[i + 1] <= 0xc2)) i += 2 + bytes.readUInt16BE(i + 2);
  assert.deepEqual([bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)], [1200, 630], address);
  assert.ok(bytes.length < 300_000, `${address}: ${bytes.length} bytes`);
}

d1("migrations", "apply", "token-usage-ranking");
const args = ["dev", "--local", "--ip", "127.0.0.1", "--port", String(port), "--persist-to", state, "--test-scheduled"];
const server = spawn(wrangler, args, { cwd, env, detached: true, stdio: "ignore" });
try {
  for (let i = 0; !(await fetch(`${base}/v1/health`).catch(() => null))?.ok; i++) {
    assert.ok(i < 120 && server.exitCode === null, "wrangler dev did not start");
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  const ids = Array.from({ length: 6 }, () => randomUUID());
  for (const installId of ids) {
    const models = [{ model: "anthropic/claude-opus-5-5-20260115", tokens: 4e9 }, { model: "llm.acme.internal", tokens: 1e9 }];
    const answer = await call("POST", "/v1/submissions", { body: { installId, models } });
    assert.equal(answer.status, 200);
    assert.equal(answer.body.generatedAt, null);
    assert.equal(answer.body.you.tokens, 5e9);
  }

  assert.ok((await fetch(`${base}/cdn-cgi/local/scheduled?cron=17+3+*+*+*`)).ok, "the daily job failed");
  const { body } = await call("GET", "/v1/stats", { bearer: ids[0] });
  console.log(JSON.stringify(body));
  assert.equal(body.participants, 5);
  assert.deepEqual(body.models, [
    { model: "claude-opus-5-5", tokens: 24e9, share: 0.8, users: 5 },
    { model: "other", tokens: 6e9, share: 0.2, users: 5 },
  ]);

  assert.equal((await call("DELETE", "/v1/submissions", { bearer: ids[0] })).status, 204);
  assert.equal((await call("GET", "/v1/stats", { bearer: ids[0] })).status, 403);
  const tables = query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*' ORDER BY name");
  assert.deepEqual(tables.map((t) => t.name), ["blocked", "d1_migrations", "shares", "summary", "usage"]);
  const rows = query("SELECT * FROM usage");
  assert.equal(rows.length, 10);
  assert.deepEqual(Object.keys(rows[0]), ["id", "model", "tokens", "day"]);
  assert.ok(!ids.some((id) => JSON.stringify(rows).includes(id)), "an install id was stored");

  // The page and its files.
  const get = async (path) => {
    const response = await fetch(base + path);
    return { status: response.status, type: response.headers.get("Content-Type"), policy: response.headers.get("Content-Security-Policy"), url: new URL(response.url).pathname, bytes: Buffer.from(await response.arrayBuffer()) };
  };
  const llms = await get("/llms.txt");
  assert.equal(llms.type, "text/plain; charset=utf-8");
  assert.ok(!/[{]{2}/.test(llms.bytes), "a placeholder was left in llms.txt");
  const zip = await get("/token-usage-report.zip");
  assert.equal(zip.type, "application/zip");
  assert.ok(llms.bytes.includes(createHash("sha256").update(zip.bytes).digest("hex")), "llms.txt names another SHA-256");
  assert.equal((await get("/llm.txt")).url, "/llms.txt");
  for (const [path, part] of [["/", 'lang="ko"'], ["/en", 'lang="en"'], ["/demo/", "/demo/report"], ["/demo/report", "<canvas"]]) {
    const page = await get(path);
    assert.deepEqual([page.status, page.type, page.url], [200, "text/html; charset=utf-8", path], path);
    assert.ok(page.bytes.includes(part), path);
    assert.match(page.policy, /^default-src 'none'; /, path);
    assert.ok(!/[{]{2}(BASE|SHA256|SIZE)/.test(page.bytes), path);
    for (const [, link] of path === "/demo/report" ? [] : String(page.bytes).matchAll(/(?:href|src)="(\/[^"#]*)/g)) assert.equal((await get(link)).status, 200, `${path} links to ${link}`);
  }

  // The first screen: the clips are there and may be played, and the figures in the page are those of the clips.
  assert.equal(TRIPS[1].tokens, sampleTotal, "the second trip has the numbers of the sample report");
  for (const { id } of TRIPS) for (const shape of ["wide", "tall"]) assert.equal((await get(`/hero/${id}-${shape}.mp4`)).type, "video/mp4", id);
  for (const path of ["/", "/en"]) {
    const page = await get(path), html = String(page.bytes);
    assert.match(page.policy, /media-src blob:; connect-src 'self'; /, path);
    for (const { id, tokens } of TRIPS) assert.ok(html.includes(`${tokens.toLocaleString("en-US")} `) && html.includes(`"${id}":{`), `${path} ${id}`);
    for (const [, picture] of html.matchAll(/srcset="([^"]+)"/g)) assert.equal((await get(picture)).type, "image/webp", picture);
  }

  for (const path of ["/privacy.md", "/readme.md", "/readme.ko.md"]) assert.equal((await get(path)).type, "text/plain; charset=utf-8");
  assert.equal((await get("/nothing")).status, 404);
  assert.equal((await call("GET", "/v1")).body.service, "token-usage-ranking");

  // A share link from its creation to its end.
  const key = randomUUID();
  const share = (body) => call("POST", "/v1/shares", { bearer: key, body });
  const made = await share({ name: "지민", listed: true, models: [{ model: "claude-opus-5-5", tokens: 2_100_000_000 }, { model: "llm.acme.internal", tokens: 668_123_456 }] });
  assert.equal(made.status, 200);
  assert.match(made.body.id, /^[A-Za-z0-9_-]{16}$/);
  const path = `/s/${made.body.id}`;
  const first = await sharedPage(`${path}?l=ko`);
  const { origin } = new URL(first.meta["og:url"]); // wrangler puts the address of `routes` here
  const title = "지민의 2026년 토큰 여행: 27.7억 토큰", text = "토큰 하나를 1cm로 치면 27,700km, 지구 지름의 2.2배입니다. 책상에서 우주까지 직접 따라가 보세요.";
  const alt = "27.7억 토큰, 27,700km. 빛나는 줄이 어디까지 닿았는지 보여 주는 그림", image = first.meta["og:image"];
  assert.deepEqual(first.meta, {
    viewport: "width=device-width, initial-scale=1, viewport-fit=cover", "color-scheme": "dark", "theme-color": "#05060a", robots: "noindex", description: text,
    "og:type": "website", "og:site_name": "토큰 보이저", "og:title": title, "og:description": text, "og:url": `${origin}${path}?l=ko`, "og:locale": "ko_KR",
    "og:image": image, "og:image:type": "image/jpeg", "og:image:width": "1200", "og:image:height": "630", "og:image:alt": alt,
    "twitter:card": "summary_large_image", "twitter:title": title, "twitter:description": text, "twitter:image": image, "twitter:image:alt": alt,
  });
  assert.ok(image.startsWith(`${origin}${path}/og.jpg?l=ko&v=`), image);
  assert.equal(first.title, "지민의 2026년 토큰 여행");
  assert.deepEqual(first.data.web, { kind: "shared", name: "지민", url: `${origin}${path}?l=ko` });
  for (const file of first.files) {
    const response = await fetch(base + file);
    assert.equal(response.status, 200, file);
    if (file.startsWith("/app/")) assert.equal(response.headers.get("Cache-Control"), "public, max-age=31536000, immutable", file);
    if (file.endsWith("app.js")) assert.match(await response.text(), /THIRD-PARTY NOTICES/);
  }
  // Without no-transform Cloudflare may put its analytics script into the pages.
  for (const page of ["/", "/en", "/privacy", "/en/privacy", "/demo/", "/demo/report", "/signals", path]) {
    const response = await fetch(base + page);
    assert.match(response.headers.get("Content-Type"), /^text\/html/, page);
    assert.match(response.headers.get("Cache-Control"), /\bno-transform\b/, page);
  }
  await checkPicture(image);
  await checkPicture((await sharedPage("/signals?l=ko")).meta["og:image"]);

  const { signals } = (await call("GET", "/v1/signals")).body;
  assert.deepEqual(signals, [{ tokens: 2_800_000_000, models: ["claude-opus-5-5", "other"] }]);

  assert.deepEqual((await share({ name: null, listed: false, models: [{ model: "gpt-6", tokens: 41_000_000_000 }] })).body, made.body);
  const second = await sharedPage(`${path}?l=en`);
  assert.equal(second.meta["og:title"], "A 2026 token voyage: 41 billion tokens");
  assert.notEqual(second.meta["og:image"], image);
  await checkPicture(second.meta["og:image"]);
  assert.deepEqual((await call("GET", "/v1/signals")).body.signals, []);
  const stored = query("SELECT * FROM shares");
  assert.deepEqual(Object.keys(stored[0]), ["id", "name", "models", "listed", "day"]);
  assert.ok(stored.length === 1 && !JSON.stringify(stored).includes(key), "the key of a link was stored");

  assert.equal((await call("DELETE", "/v1/shares", { bearer: key })).status, 204);
  const gone = await fetch(`${base}${path}?l=ko`);
  assert.equal(gone.status, 404);
  assert.match(await gone.text(), /이 링크는 열 수 없습니다/);
  assert.equal((await fetch(at(second.meta["og:image"]))).status, 404);
  assert.deepEqual(query("SELECT * FROM shares"), []);
  console.log("e2e: ok");
} finally {
  if (server.exitCode === null) {
    process.kill(-server.pid, "SIGTERM"); // the group this script started: wrangler and workerd
    await new Promise((resolve) => server.once("exit", resolve));
  }
  rmSync(state, { recursive: true, force: true });
}
