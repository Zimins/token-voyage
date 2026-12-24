// 스탬프 도안: 사다리 단계마다 작은 그림 하나 (네온 관 선화). 한 변 64 의 상자(가운데 0,0 · 반지름 28 안쪽)에 그린다.
//   a = 주 관(그 단계의 색) · b = 보조 관(더 밝은 심) · f = 보조 색으로 채운 점 · g = 주 색으로 채운 점 · p = 색 이름(NEON)
// 단계 id 로 찾고, 없으면 그 단계의 group 도안, 그것도 없으면 길잡이 마름모를 쓴다: 사다리에 단계가 늘어도 깨지지 않는다.
// 도시 쌍(stage.variant)이 자리를 대신한 단계는 id 가 무엇이든 'pair' 도안이다: 그 단계는 서울–부산이지 우주정거장이 아니다.
import { P } from './stamps.neon.js';

const GROUND = 'M-27 22H27';
const at = P.at;
const rays = (cx, cy, r0, r1, r1b, n) => {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n, r = i % 2 ? r1b : r1, c = Math.cos(a), s = Math.sin(a);
    d += `M${(cx + r0 * c).toFixed(2)} ${(cy + r0 * s).toFixed(2)}L${(cx + r * c).toFixed(2)} ${(cy + r * s).toFixed(2)}`;
  }
  return d;
};
const sat = at(0, 0, 27, 11, -18, -42);       // 저궤도 위의 위성 자리
const arrowTip = at(0, 0, 28, 10, -16, -28);   // 지구 한 바퀴 화살표의 끝
const yearPlanet = at(0, 3, 26, 11, 0, 205);
const proximaB = at(-3, -1, 25, 8, -14, 38);
const orbitPlanet = at(0, 0, 27, 11, -15, 40);

export const STAMP_ART = {
  // ── 책상 · 집
  screen: { p: 'amber', a: `${P.rect(-21, -19, 42, 29, 3)}M0 10V18M-10 19H10`, b: 'M-14 -10H4M-14 -3H-4', f: P.circle(9, -3, 1.8) },
  desk: { p: 'amber', a: `${GROUND}M-19 22a8 4.5 0 0 1 16 0M-11 18L-17 0L0 -14M3.2 -16.4L14.6 -11.2L-1.4 0.8L-3.2 -11.6Z`, b: 'M9 -1L14 6M16 -6L23 -2M2 4L3 11' },
  room: { p: 'amber', a: `${GROUND}M-12 22V-21H12V22`, b: P.rect(-6, -15, 12, 10, 1.5), f: P.circle(6.5, 5, 2) },
  home: { p: 'amber', a: `M-24 -2L0 -24L24 -2M-18 -7V22H18V-7M-11 22V8H-3V22M11 -14V-21H16V-9.5`, b: P.rect(5, 5, 8.5, 8.5, 1.2) },
  building: { p: 'amber', a: `${GROUND}${P.rect(-13, -25, 26, 47, 2)}M-3 22V15H3V22`, f: P.dots([[-6, -17], [0, -17], [6, -17], [-6, -9], [6, -9], [0, -1], [6, -1], [-6, 7], [0, 7]], 1.7) },
  // ── 골목 · 동네
  street: { p: 'coral', a: `${GROUND}M-7 22V-13C-7 -21 -1 -23 5 -23H8M5 -23H17L15 -19H7Z`, b: 'M8 -14L4 5M14 -14L18 5' },
  neighbourhood: { p: 'coral', a: `${GROUND}${P.house(-17, 22, 13, 11, 8)}${P.house(0, 22, 15, 17, 9)}${P.house(17, 22, 13, 9, 8)}`, f: P.dots([[-17, 15, 1.9], [0, 11, 2.1], [17, 16, 1.9]]) },
  village: { p: 'coral', a: `${GROUND}M-14 22V-6L-8 -18L-2 -6V22M-2 4L8 -5L18 4V22M-10 22V14H-6V22`, b: 'M-8 -27.5V-18M-11.5 -23.5H-4.5', f: P.circle(8, 12, 2.3) },
  // ── 도시
  town: { p: 'pink', a: `${GROUND}M-7 22V-13H7V22M-9 -13L0 -25L9 -13M-7 6H-22V22M7 6H22V22`, b: `${P.circle(0, -4, 4.6)}`, f: P.dots([[-15, 14], [15, 14]], 1.8) },
  city: { p: 'pink', a: `M-28 22H28M-26 22V5H-17V-9H-7V-22H5V-3H15V9H26V22M-1 -22V-29`, f: P.dots([[-21.5, 12], [-12, -2], [-12, 6], [-12, 14], [-1, -15], [-1, -7], [-1, 1], [-1, 9], [10, 4], [10, 12], [20.5, 15]], 1.6) },
  metro: { p: 'pink', a: 'M-28 10H28M-12 22V-17M12 22V-17M-28 6Q-20 2 -12 -17Q0 8 12 -17Q20 2 28 6', b: 'M-6 -7V10M0 -4.5V10M6 -7V10M-20 -1.5V10M20 -1.5V10' },
  // ── 나라
  pair: { p: 'green', a: P.pin(13, -17.5, 5.6), b: 'M-12 19H5a6 6 0 0 0 0 -12H-5a6 6 0 0 1 0 -12H9', f: P.dots([[-16, 19, 2.8], [13, -17.5, 2]]) },
  country: { p: 'green', a: 'M-23 2L-17 -12L-6 -10L-1 -19L13 -17L17 -8L25 -4L21 9L11 12L7 21L-7 17L-15 20Z', b: 'M-3 8V-9L8 -5.5L-3 -2', f: P.dots([[-3, 8.5, 1.9], [24, 17, 1.6]]) },
  // ── 지구
  karman: { p: 'cyan', a: 'M0 -27C9 -18 9 -2 7 9H-7C-9 -2 -9 -18 0 -27ZM-7.5 1L-15 12V15H-7M7.5 1L15 12V15H7', b: `${P.circle(0, -9, 3.4)}M-4 13Q0 26 4 13`, f: P.dots([[-20, -14, 1.4], [21, -4, 1.2], [-22, 6, 1.1]]) },
  iss: { p: 'cyan', a: `M-16 0H-5M5 0H16${P.rect(-5, -8, 10, 16, 2.5)}${P.rect(-26, -13, 10, 26, 1)}${P.rect(16, -13, 10, 26, 1)}`, b: 'M-26 -4.5h10M-26 4.5h10M16 -4.5h10M16 4.5h10' },
  continent: { p: 'cyan', a: `${P.circle(0, 0, 22)}M-21 -6Q-12 -2 -14 6M12 -18Q16 -8 21 -6`, b: 'M-7 -13C-1 -16 8 -14 10 -8C12 -3 8 0 7 5C6 11 3 16 0 16C-3 16 -3 9 -5 5C-7 1 -12 -1 -12 -6C-12 -10 -10 -12 -7 -13Z' },
  'earth-diameter': { p: 'cyan', a: `${P.circle(0, 0, 21)}${P.ellipse(0, 0, 8.5, 21, 0)}`, b: 'M-30 0H30', f: P.dots([[-21, 0], [21, 0]], 2.5) },
  leo: { p: 'cyan', a: `${P.circle(0, 0, 9.5)}M-6 -1Q-1 -7 5 -3${P.ellipse(0, 0, 27, 11, -18)}`, b: `M${sat[0] - 6} ${sat[1] - 2.5}L${sat[0] + 6} ${sat[1] + 2.5}`, f: P.circle(sat[0], sat[1], 3) },
  'earth-circumference': { p: 'cyan', a: `${P.circle(0, 0, 17)}M-10 -6Q-4 -12 3 -8M-3 6Q4 2 10 7`, b: `${P.arc(0, 0, 28, 10, -16, 205, -28)}M${at(0, 0, 33.5, 14, -16, -12).join(' ')}L${arrowTip.join(' ')}L${at(0, 0, 22.5, 6, -16, -10).join(' ')}` },
  globe: { p: 'cyan', a: `${P.circle(0, 0, 21)}${P.ellipse(0, 0, 9, 21, 0)}M-21 0H21`, b: 'M-18 -10.5Q0 -6 18 -10.5M-18 10.5Q0 15 18 10.5' },
  // ── 달
  moon: { p: 'silver', a: 'M7 -23A23 23 0 1 0 7 23A28 28 0 0 1 7 -23Z', b: P.spark(17, -9, 6.5), f: P.dots([[22, 8, 1.6], [13, 4, 1.1]]) },
  l2: { p: 'silver', a: `${[[0, 0], [9, 0], [-9, 0], [4.5, 7.8], [-4.5, 7.8], [4.5, -7.8], [-4.5, -7.8]].map(([x, y]) => P.ngon(x, y - 8, 5.2, 6)).join('')}`, b: 'M-27 14L0 7L27 14L0 23ZM-13 15L0 11.5L13 15' },
  // ── 태양계
  'jupiter-width': { p: 'tan', a: P.circle(0, -5, 18), b: `M-16.5 -12Q0 -9.5 16.5 -12M-17.9 -4Q0 -1.5 17.9 -4M-14.5 5Q0 7.5 14.5 5M-18 20H18M-18 16V24M18 16V24` },
  'sun-circumference': { p: 'orange', a: P.circle(0, 0, 15), b: `${P.arc(0, 0, 28, 10, -16, 205, -28)}M${at(0, 0, 33.5, 14, -16, -12).join(' ')}L${arrowTip.join(' ')}L${at(0, 0, 22.5, 6, -16, -10).join(' ')}`, f: P.dots([[-5, -6, 1.6], [6, 4, 2]]) },
  venus: { p: 'cream', a: P.circle(0, 0, 20), b: 'M-17.5 -7Q-8 -13 1 -7T18 -7M-19 4Q-10 -2 -1 4T17 5M-11 14Q-4 10 3 14' },
  mars: { p: 'red', a: P.circle(0, 0, 19), b: `M-14 -12.5Q-4 -8 5 -18M-13 7L1 2M-3 11L6 8${P.circle(8, -4, 3)}`, f: P.dots([[25, -15, 1.9], [-26, 11, 1.4]]) },
  sun: { p: 'orange', a: P.circle(0, 0, 11.5), b: rays(0, 0, 17.5, 27, 23, 8) },
  jupiter: { p: 'tan', a: P.circle(0, 0, 22), b: `M-19.8 -9.5Q0 -6.5 19.8 -9.5M-21.9 -1.5Q0 1.5 21.9 -1.5M-18 12.5Q-6 15 2 12.5${P.ellipse(9.5, 6.5, 5.5, 3.2, 0)}` },
  saturn: { p: 'sand', a: P.circle(0, 0, 12.5), b: `${P.arc(0, 0, 29, 8.5, -18, 180, 0)}${P.arc(0, 0, 29, 8.5, -18, 180, 203)}${P.arc(0, 0, 29, 8.5, -18, 337, 360)}` },
  uranus: { p: 'aqua', a: P.circle(0, 0, 14), b: `${P.arc(0, 0, 27, 7.5, 78, 0, 180)}${P.arc(0, 0, 27, 7.5, 78, 180, 205)}${P.arc(0, 0, 27, 7.5, 78, 335, 360)}`, f: P.circle(22, 12, 1.7) },
  neptune: { p: 'blue', a: P.circle(0, 0, 19), b: `M-18 -5Q-3 -12 18.2 -5${P.ellipse(-4, 5, 7.5, 3.4, -6)}M6 12.5H12`, f: P.circle(25, -15, 1.9) },
  'light-day': { p: 'ice', a: `${P.ellipse(-3, -7, 13.5, 6.5, -25)}${P.rect(-4, 3, 9, 7, 1.5)}M-1 -1L0 3M5 8L24 19M-4 8L-25 14`, b: `M${at(-3, -7, 13.5, 6.5, -25, 0).join(' ')}L-7 -16.5L${at(-3, -7, 13.5, 6.5, -25, 180).join(' ')}M-7 -16.5L-3 -7`, f: P.dots([[-7, -16.5, 2], [24, 19, 2.3]]) },
  'light-minute': { p: 'ice', a: `${P.circle(7, 1, 16)}M7 1V-9M7 1L14 6`, b: 'M-28 -8H-15M-30 1H-17M-28 10H-15' },
  'solar-system': { p: 'orange', a: `${P.ellipse(0, 0, 27, 11, -15)}${P.ellipse(0, 0, 15, 6, -15)}`, f: P.dots([[0, 0, 3.8], [orbitPlanet[0], orbitPlanet[1], 2.6]]) },
  // ── 별
  'scattered-disc': { p: 'ice', a: `${P.ellipse(6, -4, 25, 9.5, -38)}${P.ellipse(-9, 9, 8, 3.6, -12)}`, f: P.dots([[-9, 9, 2.4], [24, -18, 2.6], [-20, 1, 1.2], [4, 18, 1.3], [16, 12, 1.1]]) },
  oort: { p: 'ice', a: P.spark(0, 0, 6.5), b: 'M9.5 -6L21 -15M11.5 -3L24 -8', f: P.circle(8, -4.5, 2.6),
    g: P.dots([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => { const a = (Math.PI * 2 * i) / 16 + 0.2, r = 24 + ((i * 7) % 3 - 1) * 2.4; return [r * Math.cos(a), r * Math.sin(a), 1.5 + (i % 3) * 0.3]; })) }, // 혜성이 지나는 쪽은 비운다
  'light-year': { p: 'ice', a: `${P.ellipse(0, 3, 26, 11, 0)}${P.spark(0, 3, 6)}`, b: 'M-22 22L22 -22M13 -22H22V-13', f: P.circle(yearPlanet[0], yearPlanet[1], 2.7) },
  proxima: { p: 'red', a: P.spark(-3, -1, 17), b: P.arc(-3, -1, 25, 8, -14, 168, 12), f: P.circle(proximaB[0], proximaB[1], 2.7) },
  sirius: { p: 'ice', a: `${P.spark(-2, 0, 23)}M4.4 6.4L8.6 10.6M-8.4 6.4L-12.6 10.6M4.4 -6.4L8.6 -10.6M-8.4 -6.4L-12.6 -10.6`, b: P.circle(19, 15, 3.2) },
  'trappist-1': { p: 'red', a: P.circle(-19, 0, 8.5), f: P.dots([[-5.5, 0, 1.6], [-0.5, 0, 2], [5, 0, 2.2], [10.5, 0, 1.5], [16, 0, 2], [21.5, 0, 2.3], [26.5, 0, 1.5]]) },
  hyades: { p: 'ice', a: `${P.spark(-15, -12, 5.5)}${P.spark(-6, 1, 7)}${P.spark(1, 15, 5.5)}${P.spark(9, -2, 8)}${P.spark(18, -15, 5.5)}`, f: P.dots([[-20, 6, 1.3], [16, 10, 1.5], [2, -16, 1.2]]) },
  'oort-deep': { p: 'ice', a: `${P.arc(-15, 12, 11, 11, 0, -85, -5)}${P.arc(-15, 12, 21, 21, 0, -85, -5)}${P.arc(-15, 12, 31, 31, 0, -85, -5)}`, b: P.spark(17, -17, 4.5), f: P.circle(-15, 12, 3) },
  'crab-nebula': { p: 'rose', a: P.ellipse(0, 0, 25, 17, -32), b: rays(0, 0, 6, 17, 12, 10), f: P.circle(0, 0, 2.6) },
  'orion-nebula': { p: 'magenta', a: 'M-21 4C-27 -6 -17 -16 -9 -12C-5 -22 10 -21 13 -12C23 -14 27 -2 19 4C23 13 10 21 2 15C-6 22 -19 16 -21 4Z', b: P.spark(-1, 1, 6), f: P.dots([[-10, -3, 1.5], [9, -4, 1.5], [7, 8, 1.3], [-9, 8, 1.2]]) },
  star: { p: 'ice', a: P.spark(0, 0, 23), b: `${P.spark(17, -17, 5)}${P.spark(-17, 15, 4)}` },
  // ── 은하
  'galactic-centre': { p: 'violet', a: `${P.circle(0, 0, 8.5)}${P.arc(0, 0, 15, 15, 0, 195, 345)}`, b: `${P.arc(0, 0, 28, 7, -10, 180, 0)}${P.arc(0, 0, 28, 7, -10, 180, 258)}${P.arc(0, 0, 28, 7, -10, 282, 360)}` },
  'milky-way': { p: 'violet', a: `${P.spiral(0, 0, 4, 26, 200, 330)}${P.spiral(0, 0, 4, 26, 20, 330)}`, b: P.circle(9.1, 6.1, 2.9), f: P.circle(0, 0, 3.4) },
  'leo-i': { p: 'violet', a: P.ellipse(0, 0, 23, 13, -20), g: P.dots([[-12, 2, 1.6], [-6, -5, 1.3], [-3, 4, 1.8], [2, -2, 2.2], [7, 3, 1.4], [9, -7, 1.5], [14, -2, 1.2], [-1, -9, 1.1], [-15, 8, 1.1], [4, 8, 1.2]]) },
  // ── 우주
  andromeda: { p: 'magenta', a: `${P.ellipse(0, 0, 27, 9, -28)}${P.ellipse(0, 0, 16, 5, -28)}`, b: P.spark(-17, -15, 4.2), f: P.dots([[0, 0, 3], [17, 9, 2.2]]) },
  'local-group': { p: 'magenta', a: `${P.ellipse(-11, 7, 13, 5, -25)}${P.ellipse(13, -9, 10, 4, 25)}`, f: P.dots([[-11, 7, 2.2], [13, -9, 2], [2, -18, 1.3], [-20, -10, 1.2], [20, 10, 1.3], [4, 17, 1.1], [-2, -3, 1]]) },
  virgo: { p: 'magenta', a: `${P.ellipse(0, 0, 8.5, 4.2, -15)}${P.ellipse(-17, -10, 6, 2.6, 40)}${P.ellipse(16, -12, 5.5, 2.5, -35)}${P.ellipse(-14, 13, 5.5, 2.3, -20)}${P.ellipse(17, 10, 6, 2.7, 25)}`, f: P.dots([[0, 0, 1.8], [-17, -10, 1.3], [16, -12, 1.3], [-14, 13, 1.2], [17, 10, 1.3], [2, -19, 1.1], [-3, 21, 1.1], [-26, 2, 1], [27, -1, 1]]) },
  laniakea: { p: 'magenta', a: 'M-26 -13Q-8 -10 8 4M-25 7Q-8 9 8 4M-13 24Q0 16 8 4M-5 -26Q3 -10 8 4M26 -17Q16 -6 8 4M24 19Q15 12 8 4', b: P.circle(-9, -8.2, 2.5), f: P.circle(8, 4, 3.2) },
  'quasar-3c273': { p: 'magenta', a: P.ellipse(0, 0, 15, 5.5, -25), b: 'M3.5 7.5L11 24M-3.5 -7.5L-11 -24', f: P.circle(0, 0, 3) },
  'light-horizon': { p: 'magenta', a: P.circle(0, 0, 24), b: 'M0 0L16.5 -16.5M7 -16.5H16.5V-7', f: P.circle(0, 0, 3.4) },
  universe: { p: 'magenta', a: P.circle(0, 0, 26), b: 'M-16 -6L-5 -17L9 -12L17 3L6 15L-10 12L-2 -2ZM-2 -2L-16 -6M-2 -2L9 -12M-2 -2L6 15', f: P.dots([[-16, -6], [-5, -17], [9, -12], [17, 3], [6, 15], [-10, 12], [-2, -2, 2.6]], 1.7) },
  // ── 모르는 단계: 길잡이 마름모
  waypoint: { p: 'ice', a: P.ngon(0, 0, 23, 4), b: P.ngon(0, 0, 9, 4), f: P.circle(0, 0, 2.4) },
};

// 단계의 group(= 장면 레이어 id) → 대신 쓸 도안
const GROUP_ART = { desk: 'desk', home: 'home', street: 'street', city: 'city', region: 'metro', earth: 'globe', moon: 'moon', solar: 'solar-system', stars: 'star', galaxy: 'milky-way', cosmos: 'universe' };

// 단계 id 에 맞는 도안이 따로 있는지 (없으면 group 도안이나 길잡이로 그려진다)
export const hasOwnArt = (id) => Object.hasOwn(STAMP_ART, String(id ?? ''));
// 도안 이름을 고른다: 도시 쌍이면 'pair', 아니면 id → group → 'waypoint'
export function artNameFor(id, group, variant = null) {
  if (variant) return 'pair';
  if (hasOwnArt(id)) return id;
  return Object.hasOwn(GROUP_ART, group) ? GROUP_ART[group] : 'waypoint';
}
