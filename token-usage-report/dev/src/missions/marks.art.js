// 비밀 임무의 표: 우표 모양(톱니 테두리)의 네온 그림. 스탬프(둥근 소인) · 배지(육각 판)와 한눈에 구별된다.
//   drawMark(ctx, mark, { x, y, size, ignite })   mark: { id, tier, tiers }  tier 0 이면 꺼진 우표에 물음표
//   drawGuest(ctx, id, { x, y, size, caught, wave })   손님: 찾았으면 visitors.art.js 의 그림, 아직이면 그 그림의 윤곽선만
// badges.art.js 의 drawBadge 와 같은 약속: 인자만으로 그림이 정해지고, 처음 한 번 뒤로는 새로 만드는 객체가 없다.
import { NEON, PLAQUE, RIM, P, compile, fillDot, flicker, strokeTube, tubeWidth } from '../passport/stamps.neon.js';
import { drawVisitor } from './visitors.art.js';

const arrow = (x, y, dx, dy, r = 6) => `M${x - dx * r - dy * r} ${y - dy * r + dx * r}L${x} ${y}L${x - dx * r + dy * r} ${y - dy * r - dx * r}`;
const spokes = [[-162, 9, 20], [-128, 9, 15], [-86, 9, 21], [-48, 9, 14], [-14, 9, 20], [28, 9, 16], [66, 9, 20], [112, 9, 13], [150, 9, 18]];
// 한 변 64 의 상자(가운데 0,0). a = 주 관 · b = 보조 관 · f = 보조 색 점 · g = 주 색 점 · p = 색 이름
const ART = {
  guests: { p: 'lime', a: 'M-17 3C-17 -17 17 -17 17 3C17 14 9 23 0 23C-9 23 -17 14 -17 3ZM-7 -11.500L-12 -22M7 -11.500L12 -22', b: 'M-5.500 14Q0 18.500 5.500 14', g: 'M-12 1C-7 0 -3 3.500 -3.500 8C-9 9 -12.500 6 -12 1ZM12 1C7 0 3 3.500 3.500 8C9 9 12.500 6 12 1Z', f: P.dots([[-12.6, -24, 2.8], [12.6, -24, 2.8]]) },
  signal: { p: 'teal', a: 'M-19 -12C-28 5 -9 25 9 17ZM-12 13L-18 25M-25 25H-9M-5 2.500L4 -6.500', b: `${P.arc(6, -8.5, 9.5, 9.5, 0, -84, -6)}${P.arc(6, -8.5, 17, 17, 0, -80, -10)}`, f: P.circle(5.6, -8, 3) },
  dot: { p: 'blue', a: 'M-25 -20L-6 26M-12 -26L9 26M3 -26L24 20', b: P.circle(7, -1, 8.6), f: P.circle(7, -1, 2.7) },
  trip: { p: 'orange', a: `M-13 18V-6A13 13 0 0 1 13 -6V15${arrow(13, 17, 0, 1, 6.5)}M-24 25H24M-18 25V30M18 25V30`, b: P.spark(0, -5, 8.5) },
  polyglot: { p: 'pink', a: 'M-22 -23H2A4 4 0 0 1 6 -19V-5A4 4 0 0 1 2 -1H-12L-18 5V-1H-22A4 4 0 0 1 -26 -5V-19A4 4 0 0 1 -22 -23ZM10 -10H22A4 4 0 0 1 26 -6V11A4 4 0 0 1 22 15H18V22L11 15H-4A4 4 0 0 1 -8 11V5', b: 'M-15.500 -6.500L-10 -18L-4.500 -6.500M-13.500 -10.500H-6.500M-1.500 -1H7C7 5 3.500 9 -1.500 10.500M14 -4V11M14 3H19.500' },
  crew: { p: 'ice', a: P.poly([[-22, 12], [-10, -6], [4, 3], [13, -17]]) + P.poly([[4, 3], [22, 14]]), b: P.spark(13, -17, 10), f: P.dots([[-22, 12, 3.2], [-10, -6, 2.6], [4, 3, 3.6], [22, 14, 2.8]]) },
  voyager: { p: 'gold', a: `${P.circle(0, 0, 25)}${P.circle(0, 0, 4.6)}`, b: spokes.map(([deg, r0, r1]) => P.poly([P.at(0, 0, r0, r0, 0, deg), P.at(0, 0, r1, r1, 0, deg)])).join(''), f: P.circle(0, 0, 1.7) },
  unknown: { p: 'silver', a: 'M-9 -9.500C-9 -21 9.500 -21 9.500 -9.500C9.500 -1.500 0 -2 0 7', f: P.circle(0, 16, 2.6) },
};
// 우표의 가장자리: 변마다 같은 크기의 반원을 파낸 사각형 (단위 상자 100)
function perforated(w, h, nx, ny, r) {
  const x = w / 2, y = h / 2, gx = w / nx, gy = h / ny;
  let d = `M${-x} ${-y}`;
  const side = (n, step, dx, dy) => { for (let i = 0; i < n; i++) { const flat = (step - 2 * r) / 2; d += `l${dx * flat} ${dy * flat}a${r} ${r} 0 0 0 ${dx * 2 * r} ${dy * 2 * r}l${dx * flat} ${dy * flat}`; } };
  side(nx, gx, 1, 0); side(ny, gy, 0, 1); side(nx, gx, -1, 0); side(ny, gy, 0, -1);
  return `${d}Z`;
}
const TAU = Math.PI * 2;
let edge = null, inner = null;
const compiled = new Map();
const artOf = (id) => { let art = compiled.get(id); if (!art) { art = compile(ART[id]); compiled.set(id, art); } return art; };

export function drawMark(ctx, mark, { x, y, size, ignite = 1 } = {}) {
  if (!ctx || !(size > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const done = mark.tier > 0, id = done && Object.hasOwn(ART, mark.id) ? mark.id : 'unknown', art = artOf(id);
  if (!edge) { edge = new Path2D(perforated(76, 88, 7, 8, 3.3)); inner = new Path2D(P.rect(-30.5, -36.5, 61, 73, 2)); }
  const pal = NEON[ART[id].p], k = ignite > 1 ? 1 : ignite > 0 ? ignite : 0, lit = done ? flicker(k) : 0;
  const settle = 1 - k, pop = done ? 1 + 0.12 * settle * settle * settle : 1;
  const unit = size / 100, w = tubeWidth(size) / unit, glow = size * 0.11, dim = done ? 1 : 0.8, base = ctx.globalAlpha;
  ctx.save();
  ctx.translate(x, y); ctx.scale(unit * pop, unit * pop); ctx.rotate(-0.045); // 손으로 붙인 우표처럼 조금 기울었다
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = base * (done ? 0.94 : 0.7); ctx.fillStyle = PLAQUE; ctx.fill(edge);
  if (lit > 0) { ctx.globalAlpha = base * lit * 0.1; ctx.fillStyle = pal.glow; ctx.fill(inner); }
  ctx.globalAlpha = base;
  strokeTube(ctx, edge, pal, lit, w * 0.8, glow, dim);
  ctx.globalAlpha = base * (lit > 0 ? 0.12 + 0.26 * lit : 0.2); ctx.strokeStyle = lit > 0 ? pal.tube : RIM; ctx.lineWidth = 0.7; ctx.stroke(inner);
  ctx.globalAlpha = base;
  // 그림: 단계 점이 있으면 조금 위로
  const many = mark.tiers > 1, s = 0.94;
  ctx.save(); ctx.translate(0, many ? -5 : 0); ctx.scale(s, s);
  if (art.a) strokeTube(ctx, art.a, pal, lit, w / s, glow, dim);
  if (art.g) fillDot(ctx, art.g, pal, lit, glow, dim);
  if (art.b) strokeTube(ctx, art.b, pal.hot, lit, (w / s) * 0.8, glow * 0.7, dim);
  if (art.f) fillDot(ctx, art.f, pal.hot, lit, glow, dim);
  ctx.restore();
  if (many) for (let i = 0; i < mark.tiers; i++) {
    ctx.beginPath(); ctx.arc((i - (mark.tiers - 1) / 2) * 7, 29.5, 2, 0, TAU);
    fillDot(ctx, null, pal.hot, i < mark.tier ? lit : 0, glow * 0.5, dim);
  }
  ctx.restore();
}

// 아직 만나지 못한 손님의 윤곽선. 그림을 세 배 크기로 그려 빛무리를 버리고 겉모양만 남긴 뒤(안쪽의 틈도 메운다), 그 둘레를 가늘게 두른다.
// 여권이 열릴 때 한 번 그린다: 프레임마다 부르는 함수가 아니다.
const OUTLINE = '#7d8aa6', FINE = 3, SOLID = 165, TURNS = 24;
const sheet = (px, read = false) => { const canvas = document.createElement('canvas'); canvas.width = px; canvas.height = px; return canvas.getContext('2d', { willReadFrequently: read }); };
function silhouette(id, size, px) {
  const c = sheet(px, true);
  drawVisitor(c, id, { x: px / 2, y: px / 2, size, out: 1 });
  const image = c.getImageData(0, 0, px, px), data = image.data, outside = new Uint8Array(px * px), stack = [0];
  outside[0] = 1;
  while (stack.length) {
    const i = stack.pop(), x = i % px, y = (i - x) / px;
    for (let d = 0; d < 4; d++) {
      const nx = x + (d === 0) - (d === 1), ny = y + (d === 2) - (d === 3), n = ny * px + nx;
      if (nx < 0 || ny < 0 || nx >= px || ny >= px || outside[n] || data[n * 4 + 3] > SOLID) continue;
      outside[n] = 1; stack.push(n);
    }
  }
  for (let i = 0; i < outside.length; i++) data[i * 4 + 3] = outside[i] ? 0 : 255;
  c.putImageData(image, 0, 0);
  c.globalCompositeOperation = 'source-in'; c.fillStyle = OUTLINE; c.fillRect(0, 0, px, px);
  return c.canvas;
}
export function drawGuest(ctx, id, { x, y, size, caught = false, wave = 0 } = {}) {
  if (!ctx || !(size > 0)) return;
  if (caught) { drawVisitor(ctx, id, { x, y, size, out: 1, wave }); return; }
  const box = size * 1.14, px = Math.ceil(box * FINE), inside = silhouette(id, size * FINE, px), line = sheet(px), r = Math.max(1.1, size * 0.014) * FINE;
  for (let i = 0; i < TURNS; i++) line.drawImage(inside, Math.cos((i / TURNS) * TAU) * r, Math.sin((i / TURNS) * TAU) * r);
  line.globalCompositeOperation = 'destination-out'; line.drawImage(inside, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(line.canvas, x - box / 2, y - box / 2, box, box);
}
