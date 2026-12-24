/** The preview picture of a share link: a scene of og/ (made by scripts/og-scenes.mjs) with the numbers on it. */
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import jpeg from "jpeg-js";
import font from "./fonts/voyage-sans.bin";
import letterWidths from "./fonts/voyage-sans.json";
import { shareMeta } from "./gen/meta.js";
import { borders, scenes } from "./og-scenes.json";

export interface PictureInput {
  /** log10 of the distance in metres. */
  log: number;
  /** The amount of tokens, for example "28억 토큰". */
  big: string;
  /** For example "28,000 km". */
  distance: string;
  lang: string;
  siteName: string;
}
type Texts = Pick<PictureInput, "big" | "distance" | "siteName">;

const WIDTH = 1200, HEIGHT = 630, QUALITY = 86;
const LEFT = 64, SPAN = WIDTH - 2 * LEFT;
/** Stands for the scene in the SVG; drawPicture hands over its bytes. Never requested. */
const SCENE = "https://scene.invalid/";
const WIDTHS: Record<string, number> = letterWidths;

/**
 * The scene for a distance: the nearest one that has passed exactly the same stages, so that the picture never
 * shows a ring beyond the moon with a text that has not reached it.
 */
export function sceneFor(log: number): string {
  const passed = (x: number): number => borders.filter((border) => border <= x + 1e-9).length;
  const same = scenes.filter((scene) => passed(Number(scene)) === passed(log));
  const nearest = (a: string, b: string): string => (Math.abs(Number(b) - log) < Math.abs(Number(a) - log) ? b : a);
  return (same.length ? same : scenes).reduce(nearest);
}

/** One kind of space, letters and accents in one piece, no invisible direction marks. */
const clean = (text: string): string => text.normalize("NFC").replace(/\p{Cf}/gu, "").replace(/\s+/gu, " ").trim();
const drawable = (text: string): boolean => text !== "" && [...text].every((letter) => letter in WIDTHS);

/**
 * The words as they are drawn. The font has Latin, Cyrillic and Korean letters; a language it cannot write
 * (Japanese, Chinese, Hindi, Arabic) gets the English form, so that no empty boxes appear.
 */
export function pictureTexts({ log, big, distance, siteName }: Omit<PictureInput, "lang">): Texts {
  const own = { big: clean(big), distance: clean(distance), siteName: clean(siteName) };
  if (Object.values(own).every(drawable)) return own;
  const models = [{ model: "other", tokens: Math.round(10 ** (log + 2)) }];
  return shareMeta({ name: null, models, lang: "en", origin: "", id: "" });
}

const widthOf = (text: string): number => [...text].reduce((sum, letter) => sum + (WIDTHS[letter] ?? 0), 0) / 1000;
const escape = (text: string): string => text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);

export function pictureSvg({ big, distance, siteName }: Texts): string {
  // Large beside the ring; a long text is smaller and runs on below the ring.
  const size = Math.max(Math.min(108, 620 / widthOf(big)), Math.min(56, SPAN / widthOf(big)));
  const distanceSize = Math.min(50, SPAN / widthOf(distance));
  const line = (text: string, y: number, fontSize: number, fill: string): string =>
    `<text x="${LEFT}" y="${y.toFixed(1)}" font-size="${fontSize.toFixed(1)}" fill="${fill}">${escape(text)}</text>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${HEIGHT}">` +
    `<image width="${WIDTH}" height="${HEIGHT}" xlink:href="${SCENE}"/>` +
    line(siteName, 480 - size * 0.72, 34, "#a9b4c6") + line(big, 510, size, "#f2f6fa") + line(distance, 580, distanceSize, "#8fe9ff") +
    "</svg>"
  );
}

let ready: Promise<void> | undefined;

export async function drawPicture(input: PictureInput, assets: Fetcher, origin: string): Promise<Uint8Array> {
  const scene = await assets.fetch(new URL(`/og/${sceneFor(input.log)}.jpg`, origin));
  if (!scene.ok) throw new Error(`No scene for ${input.log}: ${scene.status}`);
  const background = new Uint8Array(await scene.arrayBuffer());
  await (ready ??= initWasm(resvgWasm));
  const drawing = new Resvg(pictureSvg(pictureTexts(input)), { font: { fontBuffers: [new Uint8Array(font)], defaultFontFamily: "VoyageSans SemiBold" } });
  try {
    drawing.resolveImage(SCENE, background);
    const image = drawing.render();
    try {
      return jpeg.encode({ data: image.pixels, width: WIDTH, height: HEIGHT }, QUALITY).data;
    } finally {
      image.free(); // the memory of the wasm module is not collected
    }
  } finally {
    drawing.free();
  }
}
