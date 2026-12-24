// 비밀 임무의 규칙 (MISSIONS.md). 화면도 시계도 모르는 순수한 셈이다: 기록(store.js 의 state)을 받아 무엇이 얼마나 되었는지 말한다.
//   evaluate(state, { crew, only }) → [{ id, goals, have, tier, bonus, full, keys }]  차례는 MISSIONS 의 것, 맨 끝은 모두 마치면 켜지는 'voyager'
//     승무원은 덤이다(bonus): 합쳐진 PR 이 있어야 하는 일이라, 없어도 'voyager' 는 켜진다
//     goals 단계마다의 목표 · have 지금까지 한 만큼 · tier 마친 단계의 수(0 = 아직) · full 끝 단계까지 마쳤는가
//     keys  마친 단계의 이름: 단계가 하나면 'trip', 여럿이면 'guests:3'. 기록(state.done)에 이 이름으로 남고, 한 번 남으면 거두지 않는다
//     only  이 화면에서 할 수 있는 임무의 id (없으면 모두). 할 수 없는 것은 목록에서도 "모두"에서도 빠진다
//   due(list, state) → 마쳤는데 아직 기록되지 않은 이름들
export const VISITORS = ['lamp', 'hedge', 'roof', 'farside', 'belt', 'proxima', 'between'];
export const SIGNAL_GAP_MS = 20000; // 링크를 건넨 것은 이만큼 떨어져야 새로 센다
export const DOT_LOG = Math.log10(6e12); // 보이저 1호가 뒤돌아 지구를 찍은 거리: 이보다 멀리서 골라야 "창백한 푸른 점" 이다
export const DOT_LABELS = ['missions:dot', 'solar:earth', 'stars:sun', 'galaxy:here']; // 지구이거나, 지구를 품은 태양계 전체인 라벨

const once = (id) => (state) => (state.done.includes(id) ? 1 : 0);
export const MISSIONS = [
  { id: 'guests', goals: [1, 3, 7], have: (state) => state.seen.filter((id) => VISITORS.includes(id)).length },
  { id: 'signal', goals: [1, 3, 10], have: (state) => state.counts.signal ?? 0 },
  { id: 'dot', goals: [1], have: once('dot') },
  { id: 'trip', goals: [1], have: once('trip') },
  { id: 'polyglot', goals: [5], have: (state) => state.notes.langs.length },
  { id: 'crew', goals: [1], have: (state, crew) => (findCrew(state.notes.crew, crew) ? 1 : 0), bonus: true },
];
export const LAST = 'voyager';

const keyOf = (id, goals, i) => (goals.length > 1 ? `${id}:${goals[i]}` : id);
export function evaluate(state, { crew = [], only = null } = {}) {
  const list = [];
  for (const { id, goals, have: count, bonus = false } of MISSIONS) {
    if (only && !only.includes(id)) continue;
    const have = count(state, crew);
    let tier = 0;
    goals.forEach((goal, i) => { if (have >= goal || state.done.includes(keyOf(id, goals, i))) tier = i + 1; });
    list.push({ id, goals, have, tier, bonus, full: tier === goals.length, keys: goals.slice(0, tier).map((_, i) => keyOf(id, goals, i)) });
  }
  const needed = list.filter((m) => !m.bonus), full = needed.filter((m) => m.full).length, all = state.done.includes(LAST) || (needed.length > 0 && full === needed.length);
  if (!only || only.includes(LAST)) list.push({ id: LAST, goals: [needed.length], have: full, tier: all ? 1 : 0, bonus: false, full: all, keys: all ? [LAST] : [] });
  return list;
}
export const due = (list, state) => list.flatMap((m) => m.keys).filter((key) => !state.done.includes(key));
export const missionOf = (key) => key.split(':')[0];
// 무엇이든 시작했는가: 그 전에는 여권이 수수께끼 하나만 보여 준다
export const started = (state) => state.seen.length > 0 || state.done.length > 0 || Object.keys(state.counts).length > 0 || state.notes.langs.length > 0 || state.notes.crew !== '';

// ── 승무원 명단 (data/crew.json: [{ github, for }])
// GitHub 이름의 규칙: 영문자 · 숫자 · 하이픈, 하이픈은 처음과 끝에 오거나 이어지지 않는다, 39자까지
export const GITHUB_NAME = /^[a-z\d](?:-?[a-z\d]){0,38}$/i;
export const crewName = (text) => String(text ?? '').trim().replace(/^@/, '');
export const isGithubName = (name) => name.length <= 39 && GITHUB_NAME.test(name);
export function findCrew(text, crew) {
  const name = crewName(text).toLowerCase();
  return name ? crew.find((c) => c.github.toLowerCase() === name) ?? null : null;
}
// 명단의 잘못을 사람 말로 (없으면 빈 배열). 시험이 쓴다: 합치기 전에 여기서 걸린다
export function crewErrors(crew) {
  if (!Array.isArray(crew) || !crew.length) return ['the list must be an array with at least one entry'];
  const errors = [], seen = new Set();
  crew.forEach((c, i) => {
    const at = `#${i + 1} (${c?.github ?? '?'})`, key = String(c?.github).toLowerCase();
    if (typeof c?.github !== 'string' || !isGithubName(c.github)) errors.push(`${at}: "github" is not a GitHub name (letters, digits, single hyphens, at most 39 characters, no @)`);
    if (typeof c?.for !== 'string' || !c.for.trim() || c.for.length > 80) errors.push(`${at}: "for" must say in 1 to 80 characters what it was`);
    if (/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(`${c?.for}`)) errors.push(`${at}: "for" has invisible characters`);
    for (const extra of Object.keys(c ?? {})) if (extra !== 'github' && extra !== 'for') errors.push(`${at}: unknown field "${extra}"`);
    if (seen.has(key)) errors.push(`${at}: is in the list twice`);
    seen.add(key);
  });
  return errors;
}

// ── 왕복 여행: 책상 → 우주 끝 → 책상을 20초 안에, 손으로.
//   hand(ms)  손으로 배율을 움직였다(휠 · 핀치 · + - · 레일 끌기). 시각은 그 입력 이벤트의 것이다: 여기서는 시계를 읽지 않는다
//   ride()    데려다 주는 단추를 눌렀다(내 줄 끝 · 어디로 갈까 · 레일의 눈금): 다시 손을 댈 때까지의 움직임은 세지 않는다
//   view(log) 배율이 바뀌었다 → 방금 다녀왔으면 걸린 시간(ms), 아니면 0
export const DESK_LOG = 0, EDGE_LOG = 26.4, TRIP_MS = 20000;
const AWAY = 0, AT_DESK = 1, OUT = 2, BACK = 3;
export function createTrip() {
  let at = AWAY, riding = true, now = 0, from = 0, last = Infinity;
  return {
    hand(ms) { now = ms; riding = false; },
    ride() { riding = true; at = AWAY; },
    view(log) {
      const was = last;
      last = log;
      if (riding) return 0;
      if (was <= DESK_LOG && at === AWAY) at = AT_DESK;
      if (log <= DESK_LOG) { const took = at === BACK ? now - from : Infinity; at = AT_DESK; return took <= TRIP_MS ? Math.max(1, took) : 0; }
      if (at === AT_DESK) { at = OUT; from = now; } // 책상을 떠나게 한 그 입력의 시각부터
      if (at === OUT && log >= EDGE_LOG) at = BACK;
      return 0;
    },
  };
}
