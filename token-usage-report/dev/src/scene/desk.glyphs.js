// 책상 레이어가 쓰는 작은 절차적 텍스처 둘 (파일에서 읽는 그림은 없다).
//   글자 아틀라스: 토큰 줄(scene/reach.js)과 같은 3×5 점 글자. 화면의 글과 자판의 글자가 줄과 같은 "활자"로 보이게 한다.
//   빛무리: 둥글고 부드러운 점 (전구의 빛)
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType } from 'three';
import { hash01 } from '../util/rng.js';

export const GLYPH_COLS = 16, GLYPH_ROWS = 8, GLYPH_COUNT = GLYPH_COLS * GLYPH_ROWS;
const CELL_W = 16, CELL_H = 24, DOT = 3, PITCH = 4;

// 글자 n 의 점 무늬: 15비트 (행 5 × 열 3). 테스트가 쓰도록 내보낸다.
export function glyphBits(n) {
  let bits = 0, count = 0;
  for (let i = 0; i < 15; i++) if (hash01(n * 15 + i, 7741) > 0.42) { bits |= 1 << i; count++; }
  if (count < 5) bits |= 0b010111010010010; // 너무 빈 글자는 뼈대를 더한다
  return bits;
}
// 글자 n 의 uv 사각형 [u0, v0, u1, v1]
export function glyphUv(n, out = [0, 0, 0, 0]) {
  const gx = n % GLYPH_COLS, gy = Math.floor(n / GLYPH_COLS) % GLYPH_ROWS;
  out[0] = gx / GLYPH_COLS; out[1] = gy / GLYPH_ROWS; out[2] = (gx + 1) / GLYPH_COLS; out[3] = (gy + 1) / GLYPH_ROWS;
  return out;
}

export function createGlyphAtlas() {
  const W = GLYPH_COLS * CELL_W, H = GLYPH_ROWS * CELL_H, data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 255; data[i * 4 + 1] = 255; data[i * 4 + 2] = 255; } // 색은 흰색, 모양은 알파로
  for (let n = 0; n < GLYPH_COUNT; n++) {
    const bits = glyphBits(n), ox = (n % GLYPH_COLS) * CELL_W + 2, oy = Math.floor(n / GLYPH_COLS) * CELL_H + 2;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) {
      if (!(bits & (1 << (r * 3 + c)))) continue;
      for (let y = 0; y < DOT; y++) for (let x = 0; x < DOT; x++) data[((oy + r * PITCH + y) * W + ox + c * PITCH + x) * 4 + 3] = 255;
    }
  }
  const tex = new DataTexture(data, W, H, RGBAFormat, UnsignedByteType);
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// 또렷하고 둥근 점 (가장자리만 살짝 부드럽다): 화면 배율이 높아도 점이 네모로 보이지 않는다
export function createDotTexture(size = 32) {
  const data = new Uint8Array(size * size * 4), half = (size - 1) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - half, y - half) / half, i = (y * size + x) * 4, a = Math.min(1, Math.max(0, (1 - d) / 0.28));
    data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = Math.round(a * a * (3 - 2 * a) * 255);
  }
  const tex = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// 가운데가 밝고 가장자리로 스러지는 둥근 점
export function createGlowTexture(size = 64) {
  const data = new Uint8Array(size * size * 4), half = (size - 1) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.min(1, Math.hypot(x - half, y - half) / half), i = (y * size + x) * 4;
    const a = (1 - d) ** 2 * (0.35 + 0.65 * Math.exp(-d * d * 14));
    data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = Math.round(a * 255);
  }
  const tex = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
