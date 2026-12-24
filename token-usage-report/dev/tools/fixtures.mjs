// 화면 검증용 가상 데이터를 만든다 (실제 사용 기록은 들어가지 않는다). 사용법: node tools/fixtures.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures');
const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MODELS = {
  claude: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], codex: ['gpt-6.3-astra', 'gpt-5.6-luna'], gemini: ['gemini-3-pro-preview'],
  grok: ['grok-4.7-build'], pi: ['glm-5.2', 'gpt-6-sol'], kimi: ['kimi-for-coding'], opencode: ['qwen3.8-coder'], copilot: ['gpt-5.5'], amp: ['claude-opus-5-5'], droid: ['gpt-6-luna'],
};

// perDay: 하루 평균 토큰, growth: 기간 동안 몇 배로 늘어나는지
function make({ seed, today, months, perDay, growth = 1, agents, activeRate = 0.7, completeDays = null }) {
  const rand = rng(seed), end = new Date(`${today}T00:00:00`), start = new Date(end);
  start.setMonth(start.getMonth() - months + 1, 1);
  const span = (end - start) / 864e5 || 1, days = {};
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (rand() > activeRate) continue;
    const scale = perDay * growth ** ((d - start) / 864e5 / span) * (0.15 + rand() * 1.7) * (rand() < 0.06 ? 5 : 1);
    const entry = {};
    agents.forEach((agent, k) => {
      if (k > 0 && rand() < 0.45) return;
      const share = k === 0 ? 0.6 : 0.4 / (agents.length - 1) * (0.3 + rand() * 1.4);
      entry[agent] = MODELS[agent].filter((_, j) => j === 0 || rand() < 0.4).map((m, j) => {
        const t = scale * share * (j === 0 ? 1 : 0.2), r = Math.round(t * 0.93), o = Math.round(t * 0.005), w = Math.round(t * 0.03), i = Math.round(t * 0.035);
        return { m, i, o, w, r, c: +((i * 3 + o * 15 + w * 3.75 + r * 0.3) / 1e6).toFixed(4) };
      });
    });
    days[iso(d)] = entry;
  }
  const cutoff = new Date(end); cutoff.setDate(cutoff.getDate() - 30);
  return { generatedAt: `${today}T09:30:00.000Z`, today, claudeCompleteFrom: completeDays === null ? iso(cutoff) : completeDays, days };
}

const sets = {
  // 딱 하루, 한 에이전트, 아주 적은 양
  tiny: { generatedAt: '2026-12-23T09:30:00.000Z', today: '2026-12-23', claudeCompleteFrom: '2026-11-23', days: { '2026-12-22': { claude: [{ m: 'claude-sonnet-5-5', i: 1200, o: 850, w: 9000, r: 31000, c: 0.06 }] } } },
  small: make({ seed: 7, today: '2026-12-23', months: 1, perDay: 180_000, agents: ['claude'] }),
  medium: make({ seed: 11, today: '2026-12-23', months: 7, perDay: 6_000_000, growth: 6, agents: ['claude', 'codex', 'gemini'] }),
  // 3년치, 에이전트 10개(8번째부터는 기타로 묶여야 함), 매우 큰 수
  huge: make({ seed: 23, today: '2026-12-23', months: 36, perDay: 900_000_000, growth: 40, agents: ['codex', 'claude', 'pi', 'grok', 'gemini', 'kimi', 'opencode', 'copilot', 'amp', 'droid'], activeRate: 0.9 }),
};
// 스크립트가 덧붙이는 정보(SPEC §4): 에이전트 분류, 집계 범위, 출처별 결과, 순위 서버 주소.
// 날짜별 합계는 그대로 두고 일부 날의 에이전트 이름만 바꿔, 다른 경로로 실행된 에이전트(Cowork, Multica)가 섞인 경우를 만든다.
const relabel = (data, from, to, every) => Object.keys(data.days).forEach((day, k) => {
  const agents = data.days[day];
  if (k % every === 0 && agents[from] && !agents[to]) { agents[to] = agents[from]; delete agents[from]; }
});
relabel(sets.huge, 'claude', 'claude-cowork', 3);
relabel(sets.huge, 'codex', 'multica-codex', 5);
const INFO = { 'claude-cowork': { family: 'claude', via: 'cowork' }, 'multica-codex': { family: 'codex', via: 'multica', costPartial: true } };
const agentInfo = (data) => Object.fromEntries([...new Set(Object.values(data.days).flatMap((a) => Object.keys(a)))].sort().map((id) => [id, INFO[id] ?? { family: id, via: null }]));
const ok = (id, ms) => ({ id, status: 'ok', ms });
const skip = (id, reason) => ({ id, status: 'skipped', reason, ms: 1 });
const EXTRA = {
  tiny: { coverage: [], sources: [ok('ccusage', 2100), skip('claude-cowork', 'not-found'), skip('multica-codex', 'not-found'), skip('multica-db', 'not-found'), skip('aside', 'not-found'), skip('paperclip', 'not-found'), skip('cursor', 'not-found'), ok('unmeasured', 0)] },
  small: { coverage: [{ id: 'cursor', status: 'unavailable' }], sources: [ok('ccusage', 2300), skip('claude-cowork', 'no-data'), skip('multica-codex', 'not-found'), skip('multica-db', 'not-found'), skip('aside', 'not-found'), skip('paperclip', 'not-found'), ok('cursor', 180), ok('unmeasured', 0)] },
  medium: {
    coverage: [{ id: 'cursor', status: 'partial', tokens: 2_213_708, from: '2026-08', to: '2026-10' }, { id: 'grok-bot', status: 'unavailable' }, { id: 'antigravity', status: 'unavailable' }],
    sources: [ok('ccusage', 2400), skip('claude-cowork', 'not-found'), skip('multica-codex', 'not-found'), skip('multica-db', 'no-pg-restore'), ok('aside', 310), skip('paperclip', 'not-found'), ok('cursor', 220), ok('unmeasured', 0)],
  },
  huge: {
    coverage: [{ id: 'cursor', status: 'partial', tokens: 48_213_708, from: '2024-03', to: '2026-11' }, { id: 'grok-bot', status: 'unavailable' }, { id: 'antigravity', status: 'unavailable' }, { id: 'windsurf', status: 'unavailable' }, { id: 'copilot-chat', status: 'unavailable' }, { id: 'devin', status: 'unavailable' }],
    sources: [ok('ccusage', 4100), ok('claude-cowork', 1600), ok('multica-codex', 2700), ok('multica-db', 400), ok('aside', 300), { id: 'paperclip', status: 'error', reason: 'error', ms: 31 }, ok('cursor', 200), ok('unmeasured', 0)],
  },
};
// 스크립트가 만드는 리포트는 한 해만 담는다(year). huge 는 year 가 없는 여러 해 자료로 남겨, 기간을 고르는 화면과 긴 기간을 시험한다.
for (const name of ['tiny', 'small', 'medium']) sets[name].year = '2026';
for (const [name, data] of Object.entries(sets)) Object.assign(data, { agentInfo: agentInfo(data), ...EXTRA[name], ranking: { url: '' } });
for (const [name, data] of Object.entries(sets)) {
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(data));
  const total = Object.values(data.days).flatMap((a) => Object.values(a).flat()).reduce((n, x) => n + x.i + x.o + x.w + x.r, 0);
  console.log(name, Object.keys(data.days).length, '일', total.toLocaleString('en-US'), '토큰');
}
