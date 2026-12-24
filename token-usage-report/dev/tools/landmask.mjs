// 육지/바다 마스크 생성기. 손으로만 돌린다(빌드는 이 도구를 부르지 않는다): 결과인 src/data/landmask.js 를 저장소에 넣는다.
//   자료: Natural Earth 육지 폴리곤 (퍼블릭 도메인), world-atlas 패키지(ISC)의 TopoJSON 을 topojson-client 로 푼다. 네트워크는 쓰지 않는다.
//   방법: 등장방형 격자(위도 +90 → -90, 경도 -180 → 180)의 칸마다 육지가 덮은 넓이를 재서(칸 하나를 SUB×SUB 로 나눈 주사선 채우기, 가로는 정확한 길이)
//         threshold 이상이면 육지로 친다. 줄마다 윗줄과 XOR 한 뒤 0/1 의 연속 길이를 가변 길이 정수로 적고 base64 로 싼다.
// 사용법: node tools/landmask.mjs [--width 1440] [--source land-110m] [--threshold 0.5] [--out src/data/landmask.js] [--preview out/landmask.png [--crop 100,50,150,20] [--zoom 4]] [--dry | --stdout]
//   인자 없이 돌리면 저장소에 든 src/data/landmask.js 와 똑같은 파일이 나온다 (tools/geo.test.mjs 가 확인한다).
//   --dry      파일을 쓰지 않고 크기만 알려 준다 (해상도를 고를 때)
//   --stdout   파일을 쓰지 않고 결과를 표준 출력으로 낸다 (다른 말은 하지 않는다)
//   --preview  마스크를 PNG 로도 적는다 (눈으로 확인). --crop 서경계,북위,동경계,남위 · --zoom 칸 하나의 픽셀 수
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { deflateSync, crc32 } from 'node:zlib';
import { feature } from 'topojson-client';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const W = Number(opt('--width', '1440')), H = W / 2;
const source = opt('--source', 'land-110m');
const threshold = Number(opt('--threshold', '0.5'));
const SUB = 4;
const quiet = args.includes('--stdout');
const say = (text) => { if (!quiet) console.log(text); };
if (!Number.isInteger(H) || W % 8) { console.error('--width 는 8 의 배수여야 한다'); process.exit(1); }

// ── 폴리곤의 고리(ring)들을 모은다
const topology = JSON.parse(readFileSync(require.resolve(`world-atlas/${source}.json`), 'utf8'));
const atlas = JSON.parse(readFileSync(require.resolve('world-atlas/package.json'), 'utf8'));
const land = feature(topology, topology.objects.land);
const rings = []; // { pts, sign }: 바깥 고리는 +1, 구멍(호수)은 -1
for (const f of land.features ?? [land]) {
  const g = f.geometry;
  for (const polygon of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    polygon.forEach((ring, r) => {
      // 날짜변경선을 넘는 고리(피지, 추코트카)는 경도를 이어 붙여 푼다: 이웃한 꼭짓점의 경도 차가 180° 를 넘지 않게
      const pts = ring.map(([x, y]) => [x, y]);
      for (let i = 1; i < pts.length; i++) { while (pts[i][0] - pts[i - 1][0] > 180) pts[i][0] -= 360; while (pts[i][0] - pts[i - 1][0] < -180) pts[i][0] += 360; }
      // 극을 한 바퀴 도는 고리(남극 대륙)는 풀고 나면 닫히지 않는다(끝이 시작에서 360° 떨어져 있다): 극을 지나는 변을 넣어 닫는다
      const first = pts[0], last = pts[pts.length - 1];
      if (Math.abs(last[0] - first[0]) > 180) { const pole = first[1] < 0 ? -90 : 90; pts.push([last[0], pole], [first[0], pole], [first[0], first[1]]); }
      rings.push({ pts, sign: r === 0 ? 1 : -1 });
    });
  }
}

// ── 주사선 채우기: 칸마다 덮인 넓이(0..1). 고리마다 따로 짝-홀로 채우고, 구멍은 뺀다.
const cover = new Float32Array(W * H);
const xs = [];
for (let sy = 0; sy < H * SUB; sy++) {
  const lat = 90 - ((sy + 0.5) / (H * SUB)) * 180;
  const row = Math.floor(sy / SUB) * W;
  for (const { pts, sign } of rings) {
    xs.length = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      if ((y1 <= lat) === (y2 <= lat)) continue;
      xs.push(x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // 경도 구간 [a, b] 가 칸마다 덮는 길이를 더한다 (경도는 한 바퀴를 넘어갈 수 있으므로 열 번호를 감는다)
      const a = ((xs[k] + 180) / 360) * W, b = ((xs[k + 1] + 180) / 360) * W;
      for (let c = Math.floor(a); c < b; c++) cover[row + (((c % W) + W) % W)] += (sign * (Math.min(b, c + 1) - Math.max(a, c))) / SUB;
    }
  }
}
const cells = new Uint8Array(W * H);
let landCount = 0;
for (let i = 0; i < cells.length; i++) if (cover[i] >= threshold) { cells[i] = 1; landCount++; }

// ── 부호화: 윗줄과 XOR → 연속 길이(0 으로 시작해 번갈아) → LEB128 → base64
const delta = new Uint8Array(W * H);
for (let i = 0; i < delta.length; i++) delta[i] = cells[i] ^ (i >= W ? cells[i - W] : 0);
const bytes = [];
const push = (n) => { while (n >= 0x80) { bytes.push((n & 0x7f) | 0x80); n >>>= 7; } bytes.push(n); };
let run = 0, value = 0;
for (let i = 0; i < delta.length; i++) { if (delta[i] === value) run++; else { push(run); run = 1; value ^= 1; } }
push(run);
const data = Buffer.from(bytes).toString('base64');

// 넓이 기준 육지 비율 (칸의 넓이는 cos(위도)에 비례): 실제 지구는 약 29 %
let landArea = 0, area = 0;
for (let r = 0; r < H; r++) { const w = Math.cos(((90 - ((r + 0.5) / H) * 180) * Math.PI) / 180); for (let c = 0; c < W; c++) { area += w; if (cells[r * W + c]) landArea += w; } }
say(`${source} → ${W}×${H} (칸 ${(360 / W).toFixed(3)}°) · 육지 칸 ${landCount} · 넓이 기준 육지 ${(100 * landArea / area).toFixed(1)}% · 부호화 ${bytes.length} B → base64 ${data.length} 자`);

const preview = opt('--preview', null);
if (preview) {
  // 팔레트 없는 8비트 회색 PNG. --crop 으로 일부(경도·위도 범위)만, --zoom 으로 칸 하나를 n×n 픽셀로 키워서 볼 수 있다.
  const [lon0, lat1, lon1, lat0] = opt('--crop', '-180,90,180,-90').split(',').map(Number), zoom = Number(opt('--zoom', '1'));
  const c0 = Math.round(((lon0 + 180) / 360) * W), c1 = Math.round(((lon1 + 180) / 360) * W), r0 = Math.round(((90 - lat1) / 180) * H), r1 = Math.round(((90 - lat0) / 180) * H);
  const pw = (c1 - c0) * zoom, ph = (r1 - r0) * zoom;
  const raw = Buffer.alloc((pw + 1) * ph);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) raw[y * (pw + 1) + 1 + x] = cells[(r0 + Math.floor(y / zoom)) * W + c0 + Math.floor(x / zoom)] ? 235 : 18;
  const chunk = (type, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const td = Buffer.concat([Buffer.from(type), body]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(pw, 0); head.writeUInt32BE(ph, 4); head[8] = 8; head[9] = 0;
  mkdirSync(dirname(resolve(preview)), { recursive: true });
  writeFileSync(resolve(preview), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  say(`미리보기 → ${preview} (${pw}×${ph})`);
}
if (args.includes('--dry')) process.exit(0);

const scale = { 'land-110m': '1:110m', 'land-50m': '1:50m', 'land-10m': '1:10m' }[source] ?? source;
const lines = data.match(/.{1,160}/g).map((s) => `  '${s}'`).join(' +\n');
const out = `// 육지/바다 마스크. 생성 파일이다: tools/landmask.mjs 가 만든다 (손으로 고치지 말고 도구를 다시 돌린다).
// 자료와 라이선스: Natural Earth ${scale} land — public domain (naturalearthdata.com). world-atlas ${atlas.version} (ISC) 의 TopoJSON 에서 래스터화했다.
// 모양: LANDMASK = { width, height, source } · isLand(latDeg, lonDeg) → boolean · landCells() → Uint8Array (칸마다 1 = 육지)
//   등장방형 격자: 줄 0 = 북위 90°, 열 0 = 서경 180°. 칸 하나는 ${(360 / W).toFixed(3)}° (적도에서 약 ${Math.round((40075 / W))} km). 칸 넓이의 ${Math.round(threshold * 100)}% 이상이 육지면 육지다.
//   부호화: 줄마다 윗줄과 XOR → 0/1 의 연속 길이(0 부터 번갈아, LEB128) → base64. ${bytes.length} 바이트.
const W = ${W}, H = ${H};
const DATA =
${lines};

export const LANDMASK = { width: W, height: H, source: 'Natural Earth ${scale} land (public domain), rasterised to ${W}×${H} by tools/landmask.mjs from world-atlas ${atlas.version}' };

let cells = null;
// 처음 쓸 때 한 번 푼다.
function decode() {
  const bin = atob(DATA), out = new Uint8Array(W * H);
  let at = 0, value = 0, run = 0, shift = 0;
  for (let i = 0; i < bin.length; i++) {
    const b = bin.charCodeAt(i);
    run |= (b & 0x7f) << shift;
    if (b & 0x80) { shift += 7; continue; }
    if (value) out.fill(1, at, at + run);
    at += run; value ^= 1; run = 0; shift = 0;
  }
  for (let i = W; i < out.length; i++) out[i] ^= out[i - W]; // XOR 을 되돌린다
  return out;
}
// 칸마다 0(바다) · 1(육지). 길이 width × height, 줄 우선. 돌려준 배열은 고치지 않는다.
export function landCells() { return cells ?? (cells = decode()); }

export function isLand(latDeg, lonDeg) {
  const grid = cells ?? (cells = decode());
  const row = Math.min(H - 1, Math.max(0, Math.floor(((90 - latDeg) / 180) * H)));
  const col = Math.floor(((((lonDeg + 180) % 360) + 360) % 360) / 360 * W) % W;
  return grid[row * W + col] === 1;
}
`;
if (quiet) process.stdout.write(out);
else {
  const file = resolve(root, opt('--out', 'src/data/landmask.js'));
  writeFileSync(file, out);
  say(`→ ${file} (${out.length} 자)`);
}
