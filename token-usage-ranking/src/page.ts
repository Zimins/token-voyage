/** The pages people open: a shared voyage with its preview picture, the signals, and what is left when a link is gone. */
import { APP, goneMeta, pickMetaLang, shareMeta, sharedPayload, signalsMeta, signalsPayload, type ShareMeta, type Texts } from "./gen/meta.js";
import { drawPicture, sceneFor } from "./og";
import { readShare, type Share } from "./shares";

export interface PageEnv {
  DB: D1Database;
  /** public/ */
  ASSETS: Fetcher;
}

const SHARE_PATH = /^\/s\/([^/]*)(\/og\.jpg|\/)?$/;
const SHARE_ID = /^[A-Za-z0-9_-]{16}$/;

/** All the app needs: it draws everything itself and sets its styles from code. connect-src is for /v1/signals. */
const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const SAFE = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const NOINDEX = { "X-Robots-Tag": "noindex" };

/** A piece of HTML made in this file. */
class Html {
  constructor(readonly text: string) {}
}
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text: string): string => text.replace(/[&<>"']/g, (ch) => ENTITIES[ch]!);

/** Escapes every value that is not an Html. */
function html(strings: TemplateStringsArray, ...values: Array<string | Html | Html[]>): Html {
  const texts = values.map((value) => [value].flat().map((v) => (v instanceof Html ? v.text : escape(v))).join(""));
  return new Html(strings.map((string, i) => string + (texts[i] ?? "")).join(""));
}

interface Page {
  status: number;
  /** Search engines may list it. */
  index: boolean;
  ogTitle: string;
  description: string;
  /** Absolute address of the preview picture. */
  image: string;
  /** What #plain says: the text that one sees until the app runs, and all there is without JavaScript or WebGL. */
  plain: Html;
  /** Its own address for search engines. */
  canonical?: string;
  /** What the app shows. Without it the page has no app. */
  payload?: unknown;
}

function render(meta: Texts, page: Page): Response {
  const app = page.payload !== undefined;
  const body = html`<!doctype html>
<html lang="${meta.lang}" dir="${meta.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>${meta.title}</title>
<meta name="description" content="${page.description}">
${page.index ? "" : html`<meta name="robots" content="noindex">\n`}${page.canonical ? html`<link rel="canonical" href="${page.canonical}">\n` : ""}<meta property="og:type" content="website">
<meta property="og:site_name" content="${meta.siteName}">
<meta property="og:title" content="${page.ogTitle}">
<meta property="og:description" content="${page.description}">
<meta property="og:url" content="${meta.url}">
<meta property="og:locale" content="${meta.locale}">
<meta property="og:image" content="${page.image}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${meta.imageAlt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${page.ogTitle}">
<meta name="twitter:description" content="${page.description}">
<meta name="twitter:image" content="${page.image}">
<meta name="twitter:image:alt" content="${meta.imageAlt}">
<meta name="theme-color" content="#05060a">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
${app ? html`<link rel="stylesheet" href="${APP.css}">\n` : ""}<link rel="stylesheet" href="/page.css">
</head>
<body>
${app ? new Html(APP.nodes) : ""}
<main id="plain" lang="${meta.lang}" dir="${meta.dir}"><div>
${page.plain}
<p class="links links--small"><a href="${meta.privacyUrl}">${meta.privacyText}</a><a href="${meta.sourceUrl}" rel="noopener noreferrer">${meta.sourceText}</a></p>
</div></main>
${app ? html`<script type="application/json" id="data">${new Html(JSON.stringify(page.payload).replaceAll("<", "\\u003c"))}</script>
<script src="${APP.js}"></script>\n` : ""}</body>
</html>
`;
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Language": meta.lang,
    "Content-Security-Policy": POLICY,
    // Asked for every time: a deleted link must not open from a cache.
    "Cache-Control": "private, no-cache, no-transform", // no-transform: Cloudflare must not add its analytics script
    Vary: "Accept-Language",
    ...SAFE,
    ...(page.index ? {} : NOINDEX),
  };
  return new Response(body.text, { status: page.status, headers });
}

const generalPicture = (lang: string): string => `/img/og-${lang === "ko" ? "ko" : "en"}.jpg`;
const makeLink = (meta: Texts): Html => html`<a class="make" href="${meta.makeUrl}">${meta.makeText}</a>`;

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function gonePage(lang: string, origin: string): Promise<Response> {
  const meta = goneMeta({ lang, origin });
  return render(meta, {
    status: 404,
    index: false,
    ogTitle: meta.title,
    description: meta.text,
    image: origin + generalPicture(meta.lang),
    plain: html`<h1>${meta.title}</h1>
<p class="text">${meta.text}</p>
<p class="links">${makeLink(meta)}</p>`,
  });
}

function signalsPage(lang: string, origin: string, asked: boolean): Response {
  const meta = signalsMeta({ lang, origin });
  return render(meta, {
    status: 200,
    index: true,
    canonical: asked ? meta.url : `${origin}/signals`,
    ogTitle: meta.ogTitle,
    description: meta.description,
    image: origin + generalPicture(meta.lang),
    plain: html`<h1>${meta.title}</h1>
<p class="text">${meta.description}</p>
<p class="links">${makeLink(meta)}</p>`,
    payload: signalsPayload(),
  });
}

/** A name for exactly what the picture of a link shows. */
const pictureTag = ({ log, big, distance, lang }: ShareMeta): Promise<string> => sha256(JSON.stringify([sceneFor(log), big, distance, lang]));

async function sharePage(meta: ShareMeta, share: Share, id: string, origin: string): Promise<Response> {
  const tag = await pictureTag(meta);
  return render(meta, {
    status: 200,
    index: false,
    ogTitle: meta.ogTitle,
    description: meta.description,
    image: `${origin}/s/${id}/og.jpg?l=${meta.lang}&v=${tag.slice(0, 10)}`,
    plain: html`<h1>${meta.title}</h1>
<p class="total">${meta.totalText}</p>
<p class="far">${meta.distance}${meta.sentence ? ` · ${meta.sentence}` : ""}</p>
<p class="note">${meta.noteText}</p>
<h2>${meta.modelsText}</h2>
<ul>
${meta.models.map((m) => html`<li><bdi>${m.name}</bdi><span>${m.share}</span></li>\n`)}</ul>
<p class="links">${makeLink(meta)}<a href="${meta.signalsUrl}">${meta.signalsText}</a></p>`,
    payload: sharedPayload({ ...share, url: meta.url }),
  });
}

/** The JPEG of a link, drawn once for each content. The general picture stands in when it cannot be drawn. */
async function sharePicture(meta: ShareMeta, env: PageEnv, origin: string): Promise<Response> {
  const key = `${origin}/cache/og/${await pictureTag(meta)}`;
  const cached = await caches.default.match(key);
  if (cached) return cached;
  try {
    const picture = new Response(await drawPicture(meta, env.ASSETS, origin), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400", ...SAFE, ...NOINDEX },
    });
    await caches.default.put(key, picture.clone());
    return picture;
  } catch (err) {
    // For local runs: in production no logs are kept.
    console.error("picture", String(err));
    return new Response(null, { status: 302, headers: { Location: generalPicture(meta.lang), "Cache-Control": "no-store", ...SAFE } });
  }
}

/** The answer to GET for a page of the Worker, or null when the address is not one. */
export async function readPage(request: Request, env: PageEnv): Promise<Response | null> {
  const { host, pathname, searchParams } = new URL(request.url);
  const origin = `https://${host}`; // also for somebody who came over http
  const asked = searchParams.get("l"), lang = pickMetaLang(asked, request.headers.get("Accept-Language"));
  if (pathname === "/signals" || pathname === "/signals/") return signalsPage(lang, origin, asked === lang);

  const [, id, rest] = SHARE_PATH.exec(pathname) ?? [];
  if (id === undefined) return null;
  const share = SHARE_ID.test(id) ? await readShare(env.DB, id) : null;
  const picture = rest === "/og.jpg";
  if (!share) return picture ? new Response(null, { status: 404, headers: { "Cache-Control": "no-store", ...SAFE } }) : gonePage(lang, origin);
  const meta = shareMeta({ ...share, lang, origin, id });
  return picture ? sharePicture(meta, env, origin) : sharePage(meta, share, id, origin);
}
