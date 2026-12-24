// 씨앗으로 정해지는 난수. 런타임에 Math.random() 을 쓰지 않기 위한 것 (SPEC §3.2).
// rng(seed) → next()  (0 이상 1 미만).  next.range(a, b) · next.int(n) · next.normal() · next.pick(list) · next.sphere(out)
export function hashString(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export function rng(seed = 1) {
  let a = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 0x9e3779b9;
  // mulberry32
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = (n) => Math.floor(next() * n);
  next.pick = (list) => list[Math.floor(next() * list.length)];
  // 표준정규분포 (Box–Muller)
  next.normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  // 단위 구면 위의 고른 점. out = [x, y, z]
  next.sphere = (out = [0, 0, 0]) => {
    const z = next() * 2 - 1, a2 = next() * 2 * Math.PI, r = Math.sqrt(1 - z * z);
    out[0] = r * Math.cos(a2); out[1] = z; out[2] = r * Math.sin(a2);
    return out;
  };
  return next;
}

// 상태 없는 해시: 같은 (n, seed) 는 언제나 같은 0..1 값
export function hash01(n, seed = 0) {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((seed | 0) + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
