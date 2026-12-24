// 배지 그림: 육각 판 위의 네온 관 도안과 단계 점. 스탬프(둥근 소인)와 한눈에 구별되게 판 모양이 다르다.
// drawBadge(ctx, badge, { x, y, size, ignite }) 는 drawStamp 와 같은 약속을 지킨다: 인자만으로 그림이 정해지고, 부를 때마다 새로 만드는 객체가 없다.
//   badge: evaluateBadges 의 항목. earned 면 켜지고(ignite 0..1), 아니면 꺼진 관. gold 면 금색 관에 겹테두리.
import { NEON, PLAQUE, RIM, P, flicker, tubeWidth, strokeTube, fillDot, compile } from './stamps.neon.js';

const rad = (deg) => (deg * Math.PI) / 180;
const star5 = (cx, cy, r, inner = 0.42) => {
  const pts = [];
  for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * inner : r, a = rad(-90 + 36 * i); pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); }
  return P.poly(pts, true);
};
// 월계수 가지: 호 하나와 바깥으로 뻗은 잎
const laurel = (side) => {
  let d = P.arc(0, 1, 21, 21, 0, side > 0 ? 72 : 108, side > 0 ? -62 : 242);
  for (const deg of [50, 20, -10, -40]) {
    const a = rad(side > 0 ? deg : 180 - deg), b = rad((side > 0 ? deg : 180 - deg) - side * 24);
    d += `M${(21 * Math.cos(a)).toFixed(2)} ${(1 + 21 * Math.sin(a)).toFixed(2)}L${(27.5 * Math.cos(b)).toFixed(2)} ${(1 + 27.5 * Math.sin(b)).toFixed(2)}`;
  }
  return d;
};
const head = (r, deg) => `M${P.at(0, 0, r + 6.5, r + 6.5, 0, deg - 20).join(' ')}L${P.at(0, 0, r, r, 0, deg).join(' ')}L${P.at(0, 0, r - 6.5, r - 6.5, 0, deg - 17).join(' ')}`;

// 한 변 64 의 상자(가운데 0,0). a = 주 관 · b = 보조 관 · f = 보조 색 점 · g = 주 색 점 · p = 색 이름
export const BADGE_ART = {
  rank: { p: 'silver', a: `${laurel(1)}${laurel(-1)}`, b: star5(0, 0, 11.5) },
  first: { p: 'ice', a: 'M-19 -13V13M-24 -13H-14M-24 13H-14', b: 'M-9 0H-3M3 0H9M15 0H20M21 -4.5L26 0L21 4.5' },
  anniversary: { p: 'pink', a: `${P.rect(-18, 1, 36, 18, 3)}M-24 22H24M-18 9q4.5 5 9 0t9 0t9 0t9 0M0 1V-9`, b: 'M0 -23C4.5 -18.5 3.5 -13 0 -13C-3.5 -13 -4.5 -18.5 0 -23Z' },
  streak: { p: 'red', a: 'M0 -26C2 -14 16 -10 16 4C16 15 8 23 0 23C-8 23 -16 15 -16 4C-16 -3 -11 -7 -9 -13C-5 -9 -3 -8 -2 -13C-1 -18 -1 -22 0 -26Z', b: 'M0 4C5 9 7 12 6 15.5C5 19 3 20.5 0 20.5C-3 20.5 -5 19 -6 15.5C-7 12 -3 9 0 4Z' },
  activeDays: { p: 'teal', a: 'M-15 -16V16M-6 -16V16M3 -16V16M12 -16V16', b: 'M-23 12L21 -12' },
  months: { p: 'blue', a: `${P.rect(-20, -16, 40, 37, 4)}M-20 -6H20M-10 -22V-12M10 -22V-12`, g: P.dots([[-10, 2], [0, 2], [10, 2], [-10, 12]], 2.1), f: P.circle(0, 12, 2.6) },
  weekend: { p: 'lime', a: 'M-17 -3H13V8A11 11 0 0 1 2 19H-6A11 11 0 0 1 -17 8ZM13 1H17A5 5 0 0 1 17 11H12.6M-22 24H18', b: 'M-9 -9Q-12 -13 -9 -17T-9 -25M-1 -9Q-4 -13 -1 -17T-1 -25M7 -9Q4 -13 7 -17T7 -25' },
  bigDay: { p: 'green', a: 'M5 -26L-14 3H-2L-6 26L15 -5H2Z', f: P.dots([[-21, -14, 1.6], [21, 12, 1.6], [-19, 17, 1.2], [20, -15, 1.2]]) },
  author: { p: 'violet', a: 'M0 -12C-7 -18 -17 -18 -24 -15V15C-17 12 -7 12 0 18C7 12 17 12 24 15V-15C17 -18 7 -18 0 -12ZM0 -12V18', b: 'M-18 -8Q-12 -10 -6 -6.5M-18 -1Q-12 -3 -6 0.5M-18 6Q-12 4 -6 7.5M6 -6.5Q12 -10 18 -8M6 0.5Q12 -3 18 -1' },
  cache: { p: 'cyan', a: `${P.arc(0, 0, 19, 19, 0, -160, -25)}${head(19, -25)}${P.arc(0, 0, 19, 19, 0, 20, 155)}${head(19, 155)}`, b: P.spark(0, 0, 8) },
  models: { p: 'coral', a: `${P.rect(-2, -2, 24, 24, 4)}M15 -2V-5a4 4 0 0 0 -4 -4H-5a4 4 0 0 0 -4 4V11a4 4 0 0 0 4 4H-2M8 -9V-12a4 4 0 0 0 -4 -4H-12a4 4 0 0 0 -4 4V4a4 4 0 0 0 4 4H-9`, b: P.spark(10, 10, 6.5) },
  agents: { p: 'magenta', a: `${P.rect(-17, -10, 34, 27, 7)}M0 -10V-18M-17 3H-22M17 3H22`, b: 'M-6 10H6', f: P.dots([[-7, 0, 3], [7, 0, 3], [0, -21, 2.7]]) },
  generic: { p: 'ice', a: star5(0, 0, 22) },
};

const HEX = P.ngon(0, 0, 46, 6), HEX_IN = P.ngon(0, 0, 39.5, 6);
let hex = null, hexIn = null;
const compiled = new Map();
const TAU = Math.PI * 2;

export function drawBadge(ctx, badge, { x, y, size, ignite = 1 } = {}) {
  if (!ctx || !(size > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const name = Object.hasOwn(BADGE_ART, badge?.id) ? badge.id : 'generic';
  let art = compiled.get(name);
  if (!art) { art = compile(BADGE_ART[name]); compiled.set(name, art); }
  if (!hex) { hex = new Path2D(HEX); hexIn = new Path2D(HEX_IN); }
  const earned = Boolean(badge?.earned), gold = earned && Boolean(badge?.gold);
  const pal = gold ? NEON.gold : NEON[BADGE_ART[name].p] ?? NEON.ice;
  const k = ignite > 1 ? 1 : ignite > 0 ? ignite : 0;
  const lit = earned ? flicker(k) : 0;
  const settle = 1 - k, pop = earned ? 1 + 0.12 * settle * settle * settle : 1;
  const unit = size / 100, s = unit * pop, w = tubeWidth(size) / unit, glow = size * 0.11;
  const dim = earned ? 1 : 0.8;
  const base = ctx.globalAlpha;
  const tiers = badge?.tiers?.length ?? 0, tier = badge?.tier ?? 0;

  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // 판
  ctx.globalAlpha = base * (earned ? 0.94 : 0.7);
  ctx.fillStyle = PLAQUE; ctx.fill(hex);
  if (lit > 0) { ctx.globalAlpha = base * lit * 0.09; ctx.fillStyle = pal.glow; ctx.fill(hexIn); }
  ctx.globalAlpha = base;
  strokeTube(ctx, hex, pal, lit, w, glow, dim);
  if (gold) strokeTube(ctx, hexIn, pal, lit * 0.75, w * 0.42, glow * 0.4, 0); // 금색 변형: 겹테두리
  else if (size >= 84) { ctx.globalAlpha = base * (lit > 0 ? 0.1 + 0.2 * lit : 0.2); ctx.strokeStyle = lit > 0 ? pal.tube : RIM; ctx.lineWidth = 0.55; ctx.stroke(hexIn); ctx.globalAlpha = base; }

  // 그림: 단계 점이 있으면 조금 위로
  const many = tiers > 1, ps = many ? 0.86 : 0.98, py = many ? -5 : 0;
  ctx.save();
  ctx.translate(0, py); ctx.scale(ps, ps);
  const pw = (w / ps) * 0.94;
  if (art.a) strokeTube(ctx, art.a, pal, lit, pw, glow, dim);
  if (art.g) fillDot(ctx, art.g, pal, lit, glow, dim);
  if (art.b) strokeTube(ctx, art.b, pal.hot, lit, pw * 0.82, glow * 0.7, dim);
  if (art.f) fillDot(ctx, art.f, pal.hot, lit, glow, dim);
  ctx.restore();

  // 단계 점: 얻은 단계만큼 불이 들어온다
  if (many) {
    const gap = tiers > 7 ? 4.7 : 5.6, r = tiers > 7 ? 1.5 : 1.75, x0 = -((tiers - 1) * gap) / 2;
    for (let i = 0; i < tiers; i++) {
      ctx.beginPath(); ctx.arc(x0 + i * gap, 28.5, r, 0, TAU);
      fillDot(ctx, null, pal.hot, i < tier ? lit : 0, glow * 0.5, dim);
    }
  }
  ctx.restore();
}
