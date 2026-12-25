// 도구(에이전트) id → 화면에 쓰는 이름. 고유 명사라 번역하지 않는다. 모든 모듈이 이 표 하나를 쓴다.
// payload 의 에이전트 키에는 두 가지가 있다: 도구 그대로(claude · codex)와, 다른 앱을 거쳐 실행한 것(claude-cowork · multica-codex).
//   뒤의 것은 payload.agentInfo 가 { family: 'claude', via: 'cowork' } 로 알려 준다. family 가 같은 것은 같은 도구다.
const TOOLS = {
  claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', grok: 'Grok Build', pi: 'Pi', opencode: 'OpenCode', amp: 'Amp', droid: 'Droid',
  codebuff: 'Codebuff', cline: 'Cline', hermes: 'Hermes', goose: 'Goose', openclaw: 'OpenClaw', kilo: 'Kilo Code', kimi: 'Kimi', qwen: 'Qwen Code',
  copilot: 'GitHub Copilot', antigravity: 'Antigravity', cursor: 'Cursor', zcode: 'Z Code', dsh: 'dsh', aside: 'Aside', omo: 'OmO', omp: 'Oh My Pi', senpi: 'Senpi',
};
const VIA = { cowork: 'Cowork', multica: 'Multica', paperclip: 'Paperclip', stats: 'Stats' };
const known = (map, id) => (Object.hasOwn(map, id) ? map[id] : null);
const capital = (id) => (id ? id.charAt(0).toUpperCase() + id.slice(1) : '');

// 도구 계열의 이름. 목록에 없으면 id 의 첫 글자만 크게 적는다.
export const toolName = (id) => known(TOOLS, id) ?? capital(String(id ?? ''));

// 에이전트 키 → 계열 id. agentInfo 가 없거나 그 키가 없으면 키 그대로 (물려받은 속성은 보지 않는다).
export const familyOf = (agentInfo) => (id) => { const f = agentInfo && Object.hasOwn(agentInfo, id) ? agentInfo[id]?.family : null; return typeof f === 'string' && f ? f : id; };
export const viaOf = (agentInfo) => (id) => { const v = agentInfo && Object.hasOwn(agentInfo, id) ? agentInfo[id]?.via : null; return typeof v === 'string' && v ? v : null; };
// 에이전트 키 하나의 이름: "Codex", 다른 앱을 거친 것은 "Codex · Multica"
export function agentName(id, agentInfo) {
  const via = viaOf(agentInfo)(id), name = toolName(familyOf(agentInfo)(id));
  return via ? `${name} · ${known(VIA, via) ?? capital(via)}` : name;
}
// 에이전트들을 계열로 합친 합계 [{ id, total }], 큰 것부터 (같으면 id 순)
export function byFamily(agents, agentInfo) {
  const family = familyOf(agentInfo), sums = new Map();
  for (const a of agents ?? []) if (a.total > 0) sums.set(family(a.id), (sums.get(family(a.id)) ?? 0) + a.total);
  return [...sums].map(([id, total]) => ({ id, total })).sort((a, b) => b.total - a.total || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
