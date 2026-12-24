import { env } from "cloudflare:workers";
import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import letterWidths from "../src/fonts/voyage-sans.json";
import { shareMeta } from "../src/gen/meta.js";
import { drawPicture, pictureSvg, pictureTexts, sceneFor } from "../src/og";
import { borders, scenes } from "../src/og-scenes.json";

const HOST = "https://voyage.test";
const LANGS = ["ko", "en", "ja", "zh-Hans", "zh-Hant", "es", "fr", "de", "pt-BR", "ru", "vi", "id", "hi", "ar"];
const metaOf = (tokens: number, lang: string) => shareMeta({ name: null, models: [{ model: "gpt-6", tokens }], lang, origin: HOST, id: "x" });
const textsOf = (tokens: number, lang: string) => {
  const { big, distance, siteName } = pictureTexts(metaOf(tokens, lang));
  return [siteName, big, distance];
};

describe("the scene", () => {
  it("has passed the same stages as the text", () => {
    const passed = (x: number) => borders.filter((border) => border <= x).length;
    for (const border of borders) {
      for (const log of [border - 1e-6, border, border + 1e-6]) expect(passed(Number(sceneFor(log))), String(log)).toBe(passed(log));
    }
    // 380,000 km is nearest to the scene just beyond the moon, but has not reached it.
    expect([sceneFor(Math.log10(3.8e8)), sceneFor(Math.log10(3.9e8))]).toEqual(["8.50", "8.60"]);
  });

  it("is close to the distance, also at both ends", () => {
    for (let log = 4; log <= 12; log += 0.01) expect(Math.abs(Number(sceneFor(log)) - log)).toBeLessThan(0.1);
    expect([sceneFor(-2), sceneFor(13), sceneFor(99)]).toEqual(["-1.00", "13.00", "13.00"]);
  });

  it("is in public/", async () => {
    for (const scene of scenes) {
      const answer = await env.ASSETS.fetch(`${HOST}/og/${scene}.jpg`);
      expect(answer.status, scene).toBe(200);
      expect((await answer.arrayBuffer()).byteLength, scene).toBeLessThan(100_000);
    }
  });
});

describe("the words", () => {
  it("are those of the link when the font has the letters, else English", () => {
    const tokens = 2_768_123_456, english = ["Token Voyage", "2.8 billion tokens", "27,700 km"];
    expect(textsOf(tokens, "ko")).toEqual(["토큰 보이저", "27.7억 토큰", "27,700km"]);
    expect(textsOf(tokens, "ru")).toEqual(["Token Voyage", "2,8 миллиарда токенов", "27 700 км"]);
    expect(textsOf(tokens, "vi")).toEqual(["Token Voyage", "2,8 tỷ token", "27.700 km"]);
    for (const lang of ["en", "ja", "zh-Hans", "zh-Hant", "hi", "ar"]) expect(textsOf(tokens, lang), lang).toEqual(english);
    expect(pictureTexts({ log: -2, big: "1 𝟙", distance: "1 cm", siteName: "Token Voyage" })).toMatchObject({ big: "1 token", distance: "1 cm" });
  });

  it("have only letters of the font, and fit", () => {
    for (const lang of LANGS) {
      for (let exponent = 0; exponent <= 15; exponent++) {
        for (const digits of [1, 1.234, 9.87]) {
          const tokens = Math.min(1e15, Math.round(digits * 10 ** exponent)), texts = pictureTexts(metaOf(tokens, lang));
          for (const text of [texts.siteName, texts.big, texts.distance]) {
            expect([...text].filter((letter) => !(letter in letterWidths)), `${lang} ${text}`).toEqual([]);
          }
          const size = Number(/font-size="([\d.]+)" fill="#f2f6fa"/.exec(pictureSvg(texts))![1]);
          expect(size, `${lang} ${texts.big}`).toBeGreaterThanOrEqual(50);
        }
      }
    }
  });

  it("cannot add anything to the SVG", () => {
    expect(pictureSvg({ big: `<b>&"`, distance: "1 cm", siteName: "x" })).toContain(">&#60;b&#62;&#38;&#34;</text>");
  });
});

describe("the picture", () => {
  const draw = (tokens: number, lang: string) => drawPicture(metaOf(tokens, lang), env.ASSETS, HOST);

  it("is a JPEG of 1200 × 630 that chat apps accept, with the words on it", async () => {
    const pictures = await Promise.all([draw(1, "en"), draw(2_500_000, "ko"), draw(2_768_123_456, "ru"), draw(1e15, "ja")]);
    for (const picture of pictures) {
      expect(picture.length).toBeGreaterThan(40_000);
      expect(picture.length).toBeLessThan(200_000);
      const { width, height, data } = jpeg.decode(picture, { useTArray: true });
      expect([width, height]).toEqual([1200, 630]);
      // The three lines: grey, white and cyan. The scene is dark there.
      const brightest = (top: number, bottom: number): number[] => {
        let best = [0, 0, 0];
        for (let y = top; y < bottom; y++) {
          for (let x = 64; x < 300; x++) {
            const at = (y * width + x) * 4, rgb = [...data.subarray(at, at + 3)];
            if (rgb[0]! + rgb[1]! + rgb[2]! > best[0]! + best[1]! + best[2]!) best = rgb;
          }
        }
        return best;
      };
      expect(Math.min(...brightest(470, 511))).toBeGreaterThan(220);
      const [red, green, blue] = brightest(545, 581);
      expect(red).toBeLessThan(190);
      expect(Math.min(green!, blue!)).toBeGreaterThan(210);
    }
  });

  it("is not drawn without its scene", async () => {
    const nothing = { fetch: async () => new Response(null, { status: 404 }) } as unknown as Fetcher;
    await expect(drawPicture(metaOf(1000, "en"), nothing, HOST)).rejects.toThrow("No scene");
  });
});
