// 밤의 도시 불빛을 만드는 순수 계산 (three.js 와 무관). 사진이 아니라 절차적 그림이다:
//   · 씨앗 = 시간대 표(data/geo.js)의 대표 도시들 + 그 표에 빠진 큰 도시권 몇 곳. 씨앗 둘레에 점을 뿌리고, 육지(data/landmask.js)에 떨어진 것만 남긴다.
//   · 나머지 조금은 사람이 사는 위도대의 육지에 고르게 뿌린다.
// 같은 씨앗이면 언제나 같은 점이 나온다 (util/rng.js).
import { rng } from '../util/rng.js';
import { isLand } from '../data/landmask.js';
import { ZONES } from '../data/geo.js';

const DEG = Math.PI / 180;
// 시간대 표에는 나라마다 한두 곳뿐이라 빠지는 큰 도시권 [위도, 경도] (어림 좌표, 불빛의 밀도에만 쓴다: 이름을 붙여 보여 주지 않는다)
const METROS = [
  [39.9, 116.4], [23.1, 113.3], [30.6, 104.1], [29.6, 106.5], [30.6, 114.3], [34.3, 108.9], [41.8, 123.4], [39.1, 117.2], [30.3, 120.2], [36.1, 120.4], [22.5, 114.1], [34.8, 113.6],
  [19.1, 72.9], [13.0, 77.6], [13.1, 80.3], [17.4, 78.5], [22.6, 88.4], [23.0, 72.6], [18.5, 73.9], [26.8, 80.9], [31.5, 74.3], [33.7, 73.1],
  [34.7, 135.5], [35.2, 136.9], [33.6, 130.4], [43.1, 141.3], [35.2, 129.1], [-7.3, 112.7], [16.1, 108.2], [21.0, 105.8], [3.6, 98.7], [10.3, 123.9],
  [45.5, 9.2], [41.4, 2.2], [48.1, 11.6], [53.5, -2.2], [59.9, 30.3], [50.9, 6.9], [53.6, 10.0], [45.8, 4.8], [40.8, 14.3], [50.1, 14.4], [56.3, 44.0], [55.0, 82.9],
  [-22.9, -43.2], [-15.8, -47.9], [-19.9, -43.9], [-30.0, -51.2], [-12.9, -38.5], [4.7, -74.1], [6.2, -75.6], [20.7, -103.3], [25.7, -100.3],
  [29.8, -95.4], [32.8, -96.8], [33.7, -84.4], [25.8, -80.2], [47.6, -122.3], [37.8, -122.4], [38.9, -77.0], [42.4, -71.1], [39.9, -75.2], [45.5, -73.6], [44.9, -93.3], [32.7, -117.2], [36.2, -115.1],
  [9.1, 7.4], [12.0, 8.5], [-33.9, 18.4], [-29.9, 31.0], [31.2, 29.9], [5.6, -0.2], [-4.3, 15.3], [9.0, 38.7], [15.6, 32.5], [-6.8, 39.3], [33.9, 35.5], [33.3, 44.4], [21.5, 39.2], [39.9, 32.9], [41.3, 69.2],
  [-37.8, 145.0], [-27.5, 153.0], [-31.9, 115.9],
];

// 불빛 점을 만든다 → { count, positions(단위 벡터, 지구 고정 좌표 xyz), seeds(크기 · 밝기 · 깜박임 위상 · 깜박임 빠르기) }
export function cityLights(target = 6000, seed = 'earth-lights') {
  const rand = rng(seed);
  const seeds = [];
  for (const z of Object.values(ZONES)) if (z.lat > -56) seeds.push([z.lat, z.lon, 1]);
  for (const m of METROS) seeds.push([m[0], m[1], 2.2]);
  let total = 0;
  for (const s of seeds) { s[2] *= 0.6 + rand() * 0.9; total += s[2]; }
  const positions = new Float32Array(target * 3), attrs = new Float32Array(target * 4);
  let n = 0;
  const put = (lat, lon, size, bright) => {
    if (n >= target || !isLand(lat, lon)) return false;
    const la = lat * DEG, lo = lon * DEG, c = Math.cos(la);
    positions[n * 3] = c * Math.cos(lo); positions[n * 3 + 1] = c * Math.sin(lo); positions[n * 3 + 2] = Math.sin(la);
    attrs[n * 4] = size; attrs[n * 4 + 1] = bright; attrs[n * 4 + 2] = rand(); attrs[n * 4 + 3] = rand();
    n++;
    return true;
  };
  // 도시 둘레: 촘촘한 중심 · 교외 · 넓은 주변의 세 겹
  const clustered = Math.floor(target * 0.86);
  for (const [lat, lon, weight] of seeds) {
    const want = Math.round((clustered * weight) / total);
    for (let i = 0; i < want; i++) {
      const tier = rand();
      const sigma = tier < 0.3 ? 0.22 : tier < 0.72 ? 0.8 : 2.4; // 도(°)
      for (let attempt = 0; attempt < 4; attempt++) {
        const r = Math.abs(rand.normal()) * sigma, a = rand() * 2 * Math.PI;
        const la = lat + r * Math.sin(a), lo = lon + (r * Math.cos(a)) / Math.max(0.2, Math.cos(lat * DEG));
        if (la > 84 || la < -84) continue;
        const core = tier < 0.3;
        if (put(la, lo, core ? 1.2 + rand() * 0.9 : 0.8 + rand() * 0.7, core ? 0.7 + rand() * 0.3 : 0.35 + rand() * 0.45)) break;
      }
    }
  }
  // 그 밖의 육지: 사람이 사는 위도대에 드문드문
  const p = [0, 0, 0];
  for (let guard = 0; n < target && guard < target * 40; guard++) {
    rand.sphere(p);
    const lat = Math.asin(p[1]) / DEG, lon = Math.atan2(p[2], p[0]) / DEG;
    if (lat < -48 || lat > 66) continue;
    put(lat, lon, 0.7 + rand() * 0.5, 0.22 + rand() * 0.3);
  }
  return { count: n, positions: positions.subarray(0, n * 3), seeds: attrs.subarray(0, n * 4) };
}
