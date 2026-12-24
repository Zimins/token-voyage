// 색 정의 한곳. 3D(three.js)와 2D 캔버스·CSS 가 같은 값을 쓴다. CSS 변수는 styles/base.css 에 같은 값으로 있다.
export const THEME = {
  bg: '#05060a',        // 무대 바탕 (거의 검정)
  fg: '#eef3f8',        // 본문 글자
  muted: '#8b95a7',     // 보조 글자
  line: '#bff3ff',      // 토큰 줄·내 고리 (전기 청백색)
  lineGlow: '#35c9ff',  // 그 빛무리
  amber: '#ffb45e',     // 사람의 불빛
  violet: '#9b8cff',    // 큰 이야기 고리
  gold: '#ffd36a',      // 업적 전용
  signal: '#8dffcb',    // 다른 사람들의 신호 (/signals)
  halo: 'rgba(3,5,10,0.86)', // 캔버스 글자 테두리
};

import { byFamily, familyOf as familiesOf, toolName, viaOf as viasOf } from '../data/tools.js';

// 에이전트별 범주 색 (색만으로 구분하지 않도록 UI 에서는 이름·무늬와 함께 쓴다). 업적의 금색(THEME.gold)과 헷갈리는 색은 넣지 않는다.
export const AGENT_PALETTE = ['#5cc8ff', '#ff9d5c', '#8fe388', '#c79bff', '#d6e85c', '#ff7b9c', '#5eead4', '#a3b3c9'];
const KNOWN_AGENTS = ['claude', 'codex', 'gemini', 'grok', 'pi', 'kimi', 'opencode'];
// 알려진 에이전트는 고정 색, 나머지는 순서(index)대로, 8번째부터는 '기타' 회색
export function agentColor(id, index = 0) {
  const known = KNOWN_AGENTS.indexOf(id);
  if (known !== -1) return AGENT_PALETTE[known];
  return AGENT_PALETTE[Math.min(index, AGENT_PALETTE.length - 1)];
}

// 에이전트 → 색 계열. 계열은 도구(family)이고, 색은 계열에 붙는다(순위가 아니다):
//   아는 계열은 고정 색. 모르는 계열은 이 리포트에서 비어 있는 칸을 전체 기간 사용량 순으로 받고, 칸이 모자라면 '기타'(OTHER)로 묶는다.
// agents 는 전체 기간 모델(app.modelAll)의 것을 넘긴다: 기간이나 필터를 바꿔도 남은 계열의 색이 바뀌지 않는다. 화면은 app.series 를 쓴다.
export const OTHER = 'other';
const OTHER_SLOT = AGENT_PALETTE.length - 1;        // 마지막 칸(회색)은 '기타'
export function agentSeries(agents, agentInfo = null) {
  const familyOf = familiesOf(agentInfo), viaOf = viasOf(agentInfo);
  const totals = new Map();
  for (const a of agents) totals.set(familyOf(a.id), (totals.get(familyOf(a.id)) ?? 0) + a.total);
  const fixedSlot = (family) => { const c = agentColor(family, OTHER_SLOT); return c === AGENT_PALETTE[OTHER_SLOT] ? -1 : AGENT_PALETTE.indexOf(c); };
  const slotOf = new Map();
  for (const family of totals.keys()) { const s = fixedSlot(family); if (s !== -1) slotOf.set(family, s); }
  const free = AGENT_PALETTE.map((_, s) => s).filter((s) => s !== OTHER_SLOT && ![...slotOf.values()].includes(s));
  const rest = [...totals.keys()].filter((f) => !slotOf.has(f)).sort((a, b) => totals.get(b) - totals.get(a) || a.localeCompare(b));
  const folded = [];
  rest.forEach((family, n) => {
    if (free.length) slotOf.set(family, free.shift());
    else if (rest.length - n === 1 && !folded.length) slotOf.set(family, OTHER_SLOT); // 하나만 남으면 묶지 않고 제 이름으로 회색 칸을 쓴다
    else folded.push(family);
  });
  const byId = new Map();
  const add = (id, slot, family) => { const s = byId.get(id) ?? byId.set(id, { id, slot, color: agentColor(id, slot), families: [], agents: [] }).get(id); s.families.push(family); };
  for (const [family, slot] of slotOf) add(family, slot, family);
  for (const family of folded) add(OTHER, OTHER_SLOT, family);
  const seriesOf = (agent) => (slotOf.has(familyOf(agent)) ? familyOf(agent) : OTHER);
  for (const a of agents) byId.get(seriesOf(a.id)).agents.push(a.id);
  const list = [...byId.values()].sort((a, b) => a.slot - b.slot);
  const get = (id) => byId.get(id) ?? null;
  const color = (agent) => get(seriesOf(agent))?.color ?? AGENT_PALETTE[OTHER_SLOT];
  // 어느 기간의 에이전트들을 도구로 합쳐 이름과 색을 붙인 순위 (큰 것부터): 다른 앱을 거쳐 쓴 것(multica-codex)도 그 도구로 센다
  const tools = (list) => byFamily(list, agentInfo).map((x) => ({ ...x, name: toolName(x.id), color: color(x.id) }));
  return { list, of: seriesOf, familyOf, viaOf, get, color, tools };
}

// '#rrggbb' → [r, g, b] (0..1)
export function hexToRgb(hex, out = [0, 0, 0]) {
  const n = parseInt(hex.slice(1), 16);
  out[0] = ((n >> 16) & 255) / 255; out[1] = ((n >> 8) & 255) / 255; out[2] = (n & 255) / 255;
  return out;
}
// '#rrggbb' + 투명도 → 'rgba(r,g,b,a)'
export function rgba(hex, alpha = 1) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
export function mixHex(a, b, t) {
  const x = hexToRgb(a), y = hexToRgb(b);
  const c = (i) => Math.round((x[i] + (y[i] - x[i]) * t) * 255).toString(16).padStart(2, '0');
  return `#${c(0)}${c(1)}${c(2)}`;
}
