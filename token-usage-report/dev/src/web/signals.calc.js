// 신호 목록을 다루는 순수 계산: 서버 답 읽기 · 놓을 방향 · 처음 볼 배율 · 레일의 빛. DOM 을 쓰지 않는다 (tools/signals.test.mjs).
// 신호 하나 = { id, tokens, m, log, models, dir, rank }. dir 은 길이 1인 방향, rank 는 이름표를 다는 차례(0 = 가장 먼저). 목록은 언제나 가까운 것부터다.
import { FACTS } from '../data/facts.js';
import { FRAME_MARGIN, VIEW_MIN, VIEW_MAX, frameLog } from '../journey.js';
import { smoothstep } from '../util/ease.js';
import { hash01 } from '../util/rng.js';

export const MAX_SIGNALS = 300;
// 방위: 0 = +X(화면 오른쪽), 커질수록 +Z(보는 사람 쪽). 거리 고리의 이름이 서는 쪽(reach.js 의 STAGE_ANGLE 0.95)은 비워 둔다.
const GAP_AT = 0.95, GAP = 0.5;
// 고르게 흩어지는 두 걸음(황금비와 그 다음으로 고른 수). 거리순으로 이웃한 신호들이 방위에서도, 이름표를 다는 차례에서도 떨어진다:
// 거리가 거의 같은 것이 수백 개여도 고리 하나에 고르게 놓이고, 그 가운데 이름표를 다는 것들도 한쪽에 몰리지 않는다.
// JITTER 는 나선 무늬를 흩뜨린다: 방향에는 뜻이 없으니 무늬가 보이면 안 된다.
// 거의 같은 거리에 몰린 것들은 평면에서 위아래로 조금(LIFT 라디안까지) 띄운다: 한 줄로 겹치지 않고 띠가 되며, 거리는 그대로다.
const STEP_ANGLE = 0.6180339887498949, STEP_RANK = 0.5698402909980532, JITTER = 0.05, LIFT = 0.16;
const BESIDE = 0.035; // 이만큼(로그) 안이면 거의 같은 거리로 친다
const frac = (x) => x - Math.floor(x);
// i 번째 신호의 방향. beside = 거의 같은 거리에 있는 신호의 수
export function directionOf(i, beside) {
  const jitter = (hash01(i, 17) * 2 - 1) * JITTER * 8 / Math.max(8, beside);
  const a = GAP_AT + GAP / 2 + frac(0.62 + i * STEP_ANGLE + jitter) * (Math.PI * 2 - GAP), e = (hash01(i, 29) * 2 - 1) * LIFT * smoothstep(10, 150, beside);
  return [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
}

// 서버의 답 → 목록. 모양이 다른 줄은 버린다. 답 자체가 약속과 다르면 null (불러오지 못한 것과 같다).
export function readSignals(body) {
  if (!Array.isArray(body?.signals)) return null;
  const rows = [];
  for (const s of body.signals) {
    if (!Number.isFinite(s?.tokens) || s.tokens < 1) continue;
    const models = (Array.isArray(s.models) ? s.models : []).filter((n) => typeof n === 'string' && n.trim()).slice(0, 3).map((n) => n.trim().slice(0, 80));
    rows.push({ tokens: s.tokens, models });
  }
  rows.sort((a, b) => a.tokens - b.tokens);
  const list = rows.slice(-MAX_SIGNALS).map((s, i) => {
    const m = s.tokens * FACTS.metresPerToken.value;
    return { id: `signal:${i}`, tokens: s.tokens, m, log: Math.log10(m), models: s.models, dir: null, rank: frac(i * STEP_RANK) };
  });
  list.forEach((s, i) => { s.dir = directionOf(i, firstBeyond(list, s.log + BESIDE) - firstBeyond(list, s.log - BESIDE)); });
  return list;
}

// 거리순 목록에서 log 보다 먼 첫 신호의 번호
export function firstBeyond(list, log) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].log > log) hi = mid; else lo = mid + 1; }
  return lo;
}

// 처음 볼 배율: 신호가 가장 많이, 되도록 화면의 가운데 띠에 들어오는 곳. 하나뿐이면 그 신호가 알맞게 들어오는 곳(frameLog).
export function startLogOf(list) {
  let best = null, most = 0;
  for (const at of [FRAME_MARGIN, 0.06, 0.32]) {
    for (const s of list) {
      const view = s.log + at;
      let sum = 0;
      for (const o of list) { const r = 10 ** (o.log - view); sum += smoothstep(0.12, 0.3, r) * (1 - smoothstep(0.95, 1.15, r)) * (1 - 0.2 * Math.abs(Math.log10(r) + FRAME_MARGIN)); }
      if (sum > most + 1e-9) { most = sum; best = view; }
    }
  }
  return best == null ? null : frameLog(best - FRAME_MARGIN);
}

// 지금 배율에서 신호가 어디 있는가 → { kind, n }: 'here' 화면 안에 n개 · 'beyond' 모두 더 멀리 · 'within' 모두 한 점만 하게 안쪽에 · 'none' 이 근처에는 없다(양쪽에 있다)
const NEAR = Math.log10(0.07), FAR = Math.log10(1.1);
export function whereAre(list, viewLog, out = { kind: '', n: 0 }) {
  const a = firstBeyond(list, viewLog + NEAR), b = firstBeyond(list, viewLog + FAR);
  out.n = b - a;
  out.kind = out.n > 0 ? 'here' : b === 0 ? 'beyond' : a === list.length ? 'within' : 'none';
  return out;
}

// 레일에 까는 빛: 신호가 모인 높이일수록 밝은 그러데이션 (없으면 '')
export function railGlow(list, color, steps = 180) {
  if (!list.length) return '';
  const span = VIEW_MAX - VIEW_MIN, stops = [];
  for (let i = 0; i <= steps; i++) {
    const log = VIEW_MIN + (i / steps) * span - FRAME_MARGIN;
    let sum = 0;
    for (const s of list) { const d = (s.log - log) / 0.12; if (d > -4 && d < 4) sum += Math.exp(-d * d / 2); }
    stops.push(sum);
  }
  const most = Math.max(...stops);
  for (let i = 0; i <= steps; i++) stops[i] = Math.sqrt(stops[i] / most) * 0.9; // 몇 개뿐인 높이도 보이게
  // 어두운 구간은 양 끝만 남긴다
  const keep = stops.map((a, i) => a > 0.01 || (stops[i - 1] ?? 0) > 0.01 || (stops[i + 1] ?? 0) > 0.01);
  const parts = stops.flatMap((a, i) => (keep[i] ? [`rgba(${color}, ${a > 0.01 ? a.toFixed(3) : 0}) ${((i / steps) * 100).toFixed(2)}%`] : []));
  return `linear-gradient(to top, ${parts.join(', ')})`;
}
