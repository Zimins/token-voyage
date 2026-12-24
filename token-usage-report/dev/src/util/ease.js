// 보간과 이징. 모두 순수 함수.
export const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (a === b ? (x >= b ? 1 : 0) : clamp((x - a) / (b - a)));
export const remap = (x, a, b, c, d) => lerp(c, d, invLerp(a, b, x));
export const smoothstep = (a, b, x) => { const t = invLerp(a, b, x); return t * t * (3 - 2 * t); };
export const smootherstep = (a, b, x) => { const t = invLerp(a, b, x); return t * t * t * (t * (t * 6 - 15) + 10); };

export const linear = (t) => t;
export const inQuad = (t) => t * t;
export const outQuad = (t) => 1 - (1 - t) * (1 - t);
export const inOutQuad = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const inCubic = (t) => t * t * t;
export const outCubic = (t) => 1 - (1 - t) ** 3;
export const inOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const inOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
export const outExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
export const inOutExpo = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2);
export const outBack = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

export const EASES = { linear, inQuad, outQuad, inOutQuad, inCubic, outCubic, inOutCubic, inOutSine, outExpo, inOutExpo, outBack };
// 이름이나 함수를 받아 이징 함수를 돌려준다. 이름: linear inQuad outQuad inOutQuad inCubic outCubic inOutCubic inOutSine outExpo inOutExpo outBack.
// 모르는 이름이면 한 번 경고하고 inOutCubic 을 쓴다.
const unknownEases = new Set();
export function ease(name) {
  if (typeof name === 'function') return name;
  const fn = EASES[name];
  if (fn) return fn;
  if (!unknownEases.has(name)) { unknownEases.add(name); console.warn(`[ease] unknown easing "${name}", using inOutCubic`); }
  return inOutCubic;
}

// [a, b, c, d] 구간 페이드: a 에서 나타나기 시작, b~c 에서 완전, d 에서 사라짐 (레이어 range 와 같은 규칙)
export function rangeFade(range, x) {
  if (!range) return 1;
  const a = range[0], b = range[1], c = range[2], d = range[3]; // 구조 분해는 프레임마다 반복자를 만든다
  const up = a === b ? (x >= a ? 1 : 0) : smoothstep(a, b, x);
  const down = c === d ? (x <= d ? 1 : 0) : 1 - smoothstep(c, d, x);
  return up * down;
}
// 프레임 시간과 무관한 지수 감쇠 (탐색 모드의 부드러운 줌에만 쓴다)
export const damp = (current, target, rate, dt) => lerp(current, target, 1 - Math.exp(-rate * dt));
