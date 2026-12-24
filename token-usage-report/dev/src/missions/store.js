// 비밀 임무의 기록 (MISSIONS.md). 이 브라우저에만 남고 아무 데도 보내지 않는다. 화면을 모르는 순수한 저장소다.
//   app.missions = { state, caught(id), has(id), bump(kind), count(kind), finish(id), done(id), remember(key, value), reset() }
//     state  { seen: [손님 id…], done: [임무 id…], counts: { kind: n }, notes: { crew: 'GitHub 이름', langs: ['ko'…] } }
//     caught(id)  손님을 처음 찾았으면 true 를 돌려준다         bump(kind) 센 뒤의 값을 돌려준다        finish(id) 임무를 처음 끝냈으면 true
//   바뀔 때마다 버스로 'missions' { type: 'caught' | 'count' | 'done' | 'note' | 'reset', id } 를 낸다.
//   고정 화면(freeze)과 저장할 수 없는 브라우저에서는 기억만 하고 저장하지 않는다.
import { safeStorage } from '../app.js';

export const STORE_KEY = 'token-voyage:missions:v1';
const strings = (v, max = 40) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length <= max))] : []);

export function readState(text) {
  let raw = null;
  try { raw = JSON.parse(text ?? 'null'); } catch { raw = null; }
  const counts = {};
  for (const [k, v] of Object.entries(raw?.counts ?? {})) if (Number.isSafeInteger(v) && v > 0) counts[k] = v;
  return { seen: strings(raw?.seen), done: strings(raw?.done), counts, notes: { crew: typeof raw?.notes?.crew === 'string' ? raw.notes.crew.slice(0, 40) : '', langs: strings(raw?.notes?.langs, 10) } };
}

export function createMissions(app, { storage = app.frozen ? null : safeStorage() } = {}) {
  const read = () => { try { return storage?.getItem(STORE_KEY) ?? null; } catch { return null; } };
  let state = readState(read());
  // 다른 탭에서 찾은 것을 지우지 않도록, 고치기 전에 저장된 것을 다시 읽는다
  const change = (fn, type, id) => {
    if (storage) state = readState(read());
    const result = fn(state);
    if (result === false) return false;
    try { storage?.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* 저장하지 못해도 이번에는 기억한다 */ }
    app.bus.emit('missions', { type, id });
    return result;
  };
  const add = (list, id) => (list.includes(id) ? false : (list.push(id), true));
  return {
    get state() { return state; },
    has: (id) => state.seen.includes(id),
    done: (id) => state.done.includes(id),
    count: (kind) => state.counts[kind] ?? 0,
    caught: (id) => change((s) => add(s.seen, id), 'caught', id),
    finish: (id) => change((s) => add(s.done, id), 'done', id),
    bump: (kind) => change((s) => (s.counts[kind] = (s.counts[kind] ?? 0) + 1), 'count', kind),
    remember: (key, value) => change((s) => { s.notes[key] = value; return true; }, 'note', key),
    reset: () => change((s) => { Object.assign(s, readState(null)); return true; }, 'reset', null),
  };
}
export function init(app) { app.missions = createMissions(app); }
