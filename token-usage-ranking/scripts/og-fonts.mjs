#!/usr/bin/env node
/**
 * Makes the font of the preview pictures (src/og.ts): Pretendard SemiBold, cut down to the letters needed there.
 * Usage: node scripts/og-fonts.mjs <Pretendard-SemiBold.otf>
 * Writes src/fonts/voyage-sans.bin (the font; the ending makes wrangler import it as bytes) and
 * src/fonts/voyage-sans.json (each letter with its width in thousandths of the font size).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import subsetFont from "subset-font";

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i)).join("");
// Latin with every accent of the languages of the report (Vietnamese too), Cyrillic, punctuation and the
// Korean words for the name, tokens, large numbers and distances. The font has no Han, Devanagari or Arabic letters.
const LETTERS =
  range(0x20, 0x7e) + range(0xa1, 0x17f) + "ƠơƯư" + range(0x1ea0, 0x1ef9) + range(0x400, 0x45f) + "‐–—‘’“”„…−" +
  "토큰보이저여행약천만억조경해센티미터킬로광년일";
const RESERVED = "Pretendard", NAME = "VoyageSans"; // equally long

const font = await subsetFont(readFileSync(process.argv[2]), LETTERS, { targetFormat: "sfnt", noLayoutClosure: true, noHinting: true, keepFeatures: ["kern"] });
// The licence reserves the name of the original for the original.
for (const encoding of ["latin1", "utf16le"]) {
  const [from, to] = [RESERVED, NAME].map((text) => (encoding === "latin1" ? Buffer.from(text, encoding) : Buffer.from(text, encoding).swap16()));
  for (let at = font.indexOf(from); at !== -1; at = font.indexOf(from, at + 1)) to.copy(font, at);
}

const table = (tag) => { for (let i = 0; i < font.readUInt16BE(4); i++) if (font.toString("latin1", 12 + i * 16, 16 + i * 16) === tag) return font.readUInt32BE(20 + i * 16); };
const unitsPerEm = font.readUInt16BE(table("head") + 18), longWidths = font.readUInt16BE(table("hhea") + 34);
const widthOf = (glyph) => Math.round((font.readUInt16BE(table("hmtx") + Math.min(glyph, longWidths - 1) * 4) * 1000) / unitsPerEm);
const widths = {};
for (const letter of LETTERS) {
  const glyph = glyphOf(letter.codePointAt(0));
  if (glyph) widths[letter] = widthOf(glyph);
}
writeFileSync(join(import.meta.dirname, "../src/fonts/voyage-sans.bin"), font);
writeFileSync(join(import.meta.dirname, "../src/fonts/voyage-sans.json"), `${JSON.stringify(widths)}\n`);
console.log(`${Object.keys(widths).length} letters, ${font.length} bytes; not in the font: ${[...new Set(LETTERS)].filter((letter) => !(letter in widths)).join("") || "none"}`);

/** The glyph of a letter in the cmap table (format 4, which holds everything needed here), 0 when there is none. */
function glyphOf(code) {
  const cmap = table("cmap");
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const at = cmap + font.readUInt32BE(cmap + 8 + i * 8);
    if (font.readUInt16BE(at) !== 4) continue;
    const count = font.readUInt16BE(at + 6) / 2;
    for (let k = 0; k < count; k++) {
      if (code > font.readUInt16BE(at + 14 + k * 2)) continue;
      const start = font.readUInt16BE(at + 16 + count * 2 + k * 2), delta = font.readUInt16BE(at + 16 + count * 4 + k * 2);
      const offsetAt = at + 16 + count * 6 + k * 2, offset = font.readUInt16BE(offsetAt);
      if (code < start) return 0;
      if (!offset) return (code + delta) & 0xffff;
      const glyph = font.readUInt16BE(offsetAt + offset + (code - start) * 2);
      return glyph && (glyph + delta) & 0xffff;
    }
  }
  return 0;
}
