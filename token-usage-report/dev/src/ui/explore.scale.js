// 탐색 모드의 "지금 배율을 사람 말로" 계산. DOM 을 쓰지 않는 순수 함수만 둔다 (tools/explore.test.mjs).
import { PACES } from '../data/paces.js';
import { FACTS } from '../data/facts.js';
import { frameLog } from '../journey.js';

// 어느 거리부터 어떤 탈것으로 말할지. 화면 표현의 경계일 뿐 물리 상수가 아니다.
//   arm 은 어른이 앉아서 팔을 뻗어 닿는 거리쯤, steps 는 여남은 걸음 안쪽.
//   fly 의 끝은 지구 한 바퀴쯤: 그보다 멀면 비행기로는 갈 수 없으니 빛으로 말한다.
export const PACE_LIMITS = { arm: 0.8, steps: 6, walk: 5e3, drive: 1e6, fly: 4e7 };

// 보기 반경(m)까지 가는 데 걸리는 시간 → out { kind, seconds }
//   kind: 'arm'(손 닿는 거리) · 'steps'(몇 걸음) · 'walk' · 'drive' · 'fly' · 'light'.  arm · steps 는 시간을 말하지 않는다(seconds 0).
export function paceFor(metres, out = { kind: '', seconds: 0 }) {
  const m = Math.abs(metres);
  const kind = m < PACE_LIMITS.arm ? 'arm' : m < PACE_LIMITS.steps ? 'steps' : m < PACE_LIMITS.walk ? 'walk' : m < PACE_LIMITS.drive ? 'drive' : m < PACE_LIMITS.fly ? 'fly' : 'light';
  out.kind = kind;
  out.seconds = kind === 'arm' || kind === 'steps' ? 0 : m / PACES[kind].value;
  return out;
}

// "약 …" 이라고 말할 시간: 알맞은 단위 하나를 고르고 값을 유효숫자 두 자리로 맞춘다 → out { unit, value }
//   화면 위의 반경 숫자가 두 자리이므로 시간도 두 자리까지만 말한다 ("약 29,837.6년" 이 아니라 "약 30,000년").
//   한 해의 길이는 광년의 정의에서 온다 (data/facts.js: 광년 = 율리우스년 × 빛의 속도).
const YEAR = FACTS.lightYear.value / FACTS.speedOfLight.value;
const SPANS = [['year', YEAR], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]];
export const roundTo2 = (n) => (n > 0 && Number.isFinite(n) ? Number(n.toPrecision(2)) : 0);
export function aboutDuration(seconds, out = { unit: '', value: 0 }) {
  let i = SPANS.length - 1;
  for (let k = 0; k < SPANS.length; k++) if (seconds >= SPANS[k][1]) { i = k; break; }
  out.unit = SPANS[i][0];
  out.value = roundTo2(seconds / SPANS[i][1]);
  return out;
}

// 보기 반경을 내 줄의 길이와 견준다 → out { kind, n }
//   'none'  기록이 없다
//   'past'  줄이 화면 밖으로 멀리 나간다: 줄이 보기 반경의 n 배
//   'edge'  줄 끝이 보기 반경 바로 바깥에 있다 (반경의 1 ~ 1.5 배)
//   'here'  줄 끝이 보기 반경 안에 있다 (반경의 절반 ~ 1 배. 반경 1 의 고리는 언제나 화면에 든다: SPEC A.4)
//   'times' 보기 반경이 줄의 n 배
//   'speck' 줄이 한 픽셀에도 못 미친다 (백만 배 넘게 물러났다)
export const RATIO_LIMITS = { past: 1.5, edge: 1, here: 0.5, speck: 1e-6 };
export function ratioFor(viewMetres, reachMetres, out = { kind: '', n: 0 }) {
  if (!(reachMetres > 0) || !(viewMetres > 0)) { out.kind = 'none'; out.n = 0; return out; }
  const f = reachMetres / viewMetres;
  if (f >= RATIO_LIMITS.past) { out.kind = 'past'; out.n = f; }
  else if (f > RATIO_LIMITS.edge) { out.kind = 'edge'; out.n = f; }
  else if (f > RATIO_LIMITS.here) { out.kind = 'here'; out.n = 1; }
  else if (f >= RATIO_LIMITS.speck) { out.kind = 'times'; out.n = 1 / f; }
  else { out.kind = 'speck'; out.n = 1 / f; }
  return out;
}

// 보기 반경을 사다리 단계의 거리와 견준다 → out { kind, index }. stages 는 거리순이다.
//   'about' 가장 가까운 단계와 거의 같은 거리다 (로그로 ABOUT 안 = 약 ±25%)
//   'past'  그렇게 가까운 단계는 없다: 보기 반경 안에 든 가장 먼 단계를 말한다 ("이 화면은 그 단계보다 멀리 본다")
//   'short' 첫 단계도 보기 반경 밖이다
//   'none'  단계가 없다
// 레일의 눈금은 frameLog 자리에 있지만 여기서는 거리 그대로 견준다: 화면에 적힌 반경 숫자 옆에 놓이는 말이라서다.
export const ABOUT = 0.1;
export function stageRelation(stages, viewLog, out = { kind: '', index: -1 }) {
  let inside = -1, near = -1, gap = Infinity;
  for (let i = 0; i < stages.length; i++) {
    const d = stages[i].log - viewLog, a = Math.abs(d);
    if (d <= 0) inside = i;
    if (a < gap) { gap = a; near = i; }
  }
  if (near === -1) { out.kind = 'none'; out.index = -1; }
  else if (gap <= ABOUT) { out.kind = 'about'; out.index = near; }
  else if (inside !== -1) { out.kind = 'past'; out.index = inside; }
  else { out.kind = 'short'; out.index = 0; }
  return out;
}

// 라벨이 놓인 곳까지의 거리가 화면에 알맞게 들어오는 view.log (모르면 null).
//   도달 레이어의 라벨(reach:you · reach:stage:<id> · reach:ring:<id>)은 여정에서, 그 밖은 라벨 위치와 레이어 단위에서 구한다.
export function viewLogFor(label, unitLog, journey) {
  const id = String(label?.id ?? '');
  if (id === 'reach:you') return journey.reach.m > 0 ? journey.viewLog : null;
  if (id.startsWith('reach:stage:')) { const s = journey.stage(id.slice(12)); return s ? frameLog(s.log) : null; }
  if (id.startsWith('reach:ring:')) { const r = journey.rings.find((x) => x.id === id.slice(11)); return r ? frameLog(r.log) : null; }
  const p = label?.pos;
  if (!p || !Number.isFinite(unitLog)) return null;
  const d = Math.hypot(p[0], p[1], p[2]) * 10 ** unitLog;
  return d > 0 ? frameLog(Math.log10(d)) : null;
}

// "어디로 갈까" 목록의 줄: 사다리 단계 · 큰 이야기 고리 · 내 줄 끝을 가까운 것부터. 고리와 내 줄은 바로 앞 단계의 묶음(group)에 넣는다.
//   → [{ kind: 'stage' | 'ring' | 'you', m, group, ref }]
const ROW_ORDER = { stage: 0, ring: 1, you: 2 };
export function jumpRows(journey) {
  const rows = journey.stages.map((s) => ({ kind: 'stage', m: s.m, group: s.group, ref: s }));
  for (const r of journey.rings) rows.push({ kind: 'ring', m: r.m, group: null, ref: r });
  if (journey.reach.m > 0) rows.push({ kind: 'you', m: journey.reach.m, group: null, ref: journey.reach });
  rows.sort((a, b) => a.m - b.m || ROW_ORDER[a.kind] - ROW_ORDER[b.kind]);
  let group = journey.stages[0]?.group ?? null;
  for (const row of rows) { if (row.group) group = row.group; else row.group = group; }
  return rows;
}
