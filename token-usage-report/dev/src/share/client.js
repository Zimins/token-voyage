// 공유 링크 클라이언트 (SHARE.md §3 · §7). 요청은 api() 한 곳에서만 나가고, 문(gate)은 사용자가 누른 일 하나를 하는 동안만 열린다.
//
// 지키는 약속 (바꾸면 tools/share.link.test.mjs 와 share.e2e.mjs 가 잡는다)
//   1. 누르기 전에는 아무것도 보내지 않는다. 링크가 이미 있고 숫자가 달라졌어도 저절로 바꾸지 않는다.
//      Chrome 에서는 이 컴퓨터의 HTML 파일들이 저장소를 함께 쓴다: 다른 사람의 리포트를 열어도 내 링크의 숫자가 그것으로 바뀌면 안 된다.
//   2. 열쇠(무작위 UUID)는 요청보다 먼저 저장한다. 저장할 수 없으면 보내지 않는다: 나중에 지울 수 없는 링크가 되기 때문이다. 랭킹의 설치 ID 와는 다른 값이다.
//   3. "지웠다"는 말은 204 를 받은 뒤에만 한다.
//   4. 일을 시작할 때마다 저장소를 다시 읽고, 한 번에 한 탭만 일한다(navigator.locks, 없으면 보낸 뒤에 다시 확인한다).
//
// 저장소의 기록: { key, id, name, listed, tokens, made }
//   made = 서버가 이 내용을 받았다고 답했다. false 면 답을 받지 못했다: 링크가 열리는지 알 수 없으므로 다시 만들거나 지울 수 있게 둔다.
// 상태가 바뀌면 버스로 'share' 를 낸다. error.code: 'offline'(닿지 않음) · 'rate'(429) · 'rejected'(받지 않음) · 'blocked'(운영자가 닫은 링크) · 'server' · 'storage'(기록할 수 없음)
import { safeStorage } from '../app.js';
import { serviceUrl } from '../rank/client.js';
import { shareModels, totalOf } from './payload.js';

export const STORE_PREFIX = 'token-voyage:share:v1:';
const TIMEOUT_MS = 15000;
const SETTLE_MS = 60; // 잠금이 없는 브라우저: 두 탭이 동시에 열쇠를 만들었으면 나중 것이 남고, 둘 다 그것을 쓴다
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHARE_ID = /^[A-Za-z0-9_-]{16}$/;

function makeKey(c) {
  if (typeof c?.randomUUID === 'function') return String(c.randomUUID()).toLowerCase();
  if (typeof c?.getRandomValues !== 'function') return null;
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

// env 는 테스트가 끼우는 것: { fetch, storage, locks, events, crypto, setTimeout }
export function createShareClient(app, env = {}) {
  const base = app.web ? null : serviceUrl(app.payload?.ranking?.url);
  const storage = 'storage' in env ? env.storage : safeStorage();
  const locks = 'locks' in env ? env.locks : globalThis.navigator?.locks;
  const events = 'events' in env ? env.events : globalThis.window; // 다른 탭이 저장소를 바꾸면 'storage' 이벤트가 온다
  const cryptoObj = env.crypto ?? globalThis.crypto;
  const later = env.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const store = base ? STORE_PREFIX + base : null;

  let gate = false;
  let rec = null;               // 저장소의 기록의 사본
  let models = null;            // 올릴 모델들. 리포트의 데이터는 바뀌지 않으므로 한 번만 만든다.
  const rows = () => (models ??= shareModels(app.modelAll));
  const changed = () => app.bus.emit('share', { busy: client.busy });

  // ── 저장소
  function load() {
    if (!storage || !store) return null;
    try {
      const r = JSON.parse(storage.getItem(store) ?? 'null');
      if (!r || typeof r !== 'object' || !UUID_V4.test(r.key)) return null;
      const made = r.made === true && SHARE_ID.test(r.id);
      return { key: r.key, id: made ? r.id : null, name: typeof r.name === 'string' ? r.name : null, listed: r.listed === true, tokens: Number.isFinite(r.tokens) ? r.tokens : 0, made };
    } catch { return null; }
  }
  function write(next) {
    try { storage.setItem(store, JSON.stringify(next)); rec = load(); return rec?.key === next.key; } catch { return false; }
  }
  function forget() { try { storage.removeItem(store); } catch { /* 지우지 못해도 링크는 이미 닫혔다 */ } rec = null; }

  // ── 요청은 여기서만 나간다
  async function api(method, key, json = null) {
    if (!gate || !base) throw new Error('share: no request without a press');
    const headers = { Authorization: `Bearer ${key}` };
    const options = { method, headers, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error' };
    if (json != null) { headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(json); }
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') options.signal = AbortSignal.timeout(TIMEOUT_MS);
    try {
      const response = env.fetch ? await env.fetch(`${base}/v1/shares`, options) : await fetch(`${base}/v1/shares`, options);
      let data = null;
      if (response.status !== 204) { try { data = await response.json(); } catch { data = null; } } // Cloudflare 가 낸 오류는 JSON 이 아닐 수 있다
      return { status: response.status, data };
    } catch { return { status: 0, data: null }; } // 네트워크 오류 · 시간 초과
  }
  const codeOf = ({ status, data }) => {
    if (status === 0) return 'offline';
    if (status === 429) return 'rate';
    if (status < 400 || status >= 500) return 'server';
    if (data?.error?.code === 'link_blocked') return 'blocked';
    // 우리 쪽 버그이거나 주소가 틀렸다. 개발자가 볼 수 있게 서버가 말한 이유를 남긴다(열쇠는 적지 않는다).
    console.error('[share] the service refused the request', status, String(data?.error?.code ?? ''), String(data?.error?.message ?? '').slice(0, 200));
    return 'rejected';
  };
  const refused = ({ status }) => status >= 400 && status < 500; // 서버가 받지 않았다고 분명히 답했다: 달라진 것이 없다

  // 일은 한 번에 하나, 탭들 사이에서도 하나씩
  async function exclusive(job) {
    let started = false;
    const once = () => { started = true; return job(); };
    if (typeof locks?.request === 'function') {
      try { return await locks.request(store, once); } catch (e) { if (started) throw e; } // 잠금을 쓸 수 없는 문서: 잠금 없이 한다
    }
    return once();
  }
  // job 은 오류 코드를 돌려준다(없으면 끝난 것이다). 던지지 않는다.
  async function run(during, job) {
    if (client.busy || !client.available) return false;
    client.busy = during; client.error = null; client.removed = false;
    changed();
    let code;
    try { code = await exclusive(job); } catch (e) { console.error('[share]', e); code = 'server'; }
    gate = false; client.busy = null;
    client.error = code ? { code, during } : null;
    changed();
    return !code;
  }

  async function put({ name, listed }) {
    const before = load(), tokens = totalOf(rows());
    const key = before?.key ?? makeKey(cryptoObj);
    // 답을 받기 전에는 새 내용을 기록하지 않는다. 처음 만드는 링크는 열쇠부터 남긴다.
    if (!key || (!before && !write({ key, id: null, name, listed, tokens, made: false }))) return 'storage';
    if (!before && typeof locks?.request !== 'function') { await new Promise((done) => { later(done, SETTLE_MS); }); rec = load() ?? rec; }
    const mine = rec?.key ?? key;
    gate = true;
    const res = await api('POST', mine, { name, listed, models: rows() });
    const now = load();
    if (!now || now.key !== mine) { // 보내는 동안 다른 탭이 지웠거나 저장소가 비워졌다: 방금 올린 것을 남기지 않는다
      const undone = await api('DELETE', mine);
      if (undone.status !== 204 && !now) write({ key: mine, id: null, name, listed, tokens, made: false });
      rec = load();
      return 'server';
    }
    if (res.status === 200 && SHARE_ID.test(res.data?.id ?? '')) return write({ key: mine, id: res.data.id, name, listed, tokens, made: true }) ? null : 'server';
    if (refused(res) && !before) forget(); else rec = now;
    return codeOf(res);
  }
  async function erase() {
    const before = load();
    if (!before) { rec = null; client.removed = true; return null; } // 다른 탭에서 이미 지웠다
    write({ ...before, made: false }); // 답을 못 받으면 열리는지 알 수 없는 링크다: 복사해 주지 않는다
    gate = true;
    const res = await api('DELETE', before.key);
    if (res.status === 204) { if (load()?.key === before.key) forget(); else rec = load(); client.removed = true; return null; }
    if (refused(res)) write(before);
    return codeOf(res);
  }

  const client = {
    host: base ? new URL(base).host : null,
    busy: null,        // 'make' | 'remove'
    error: null,       // { code, during }
    removed: false,    // 방금 지웠다
    // 링크를 만들 수 있는 리포트인가: 서버 주소가 있고 올릴 숫자가 있다
    get available() { return Boolean(base) && rows().length > 0; },
    // 이 브라우저가 만든 링크 { id, name, listed, tokens, made } (열쇠는 내주지 않는다) 또는 null
    get link() { if (!rec) return null; const { key, ...rest } = rec; return rest; },
    get made() { return Boolean(rec?.made); },
    // 올라가 있는 숫자가 이 리포트의 것인가
    get current() { return client.made && rec.tokens === totalOf(rows()); },
    get total() { return totalOf(rows()); },
    get models() { return rows(); },
    url: () => (rec?.made ? `${base}/s/${rec.id}?l=${app.lang.code}` : null),
    // 저장소를 다시 읽는다. 누르는 일은 모두 이것부터 한다: 다른 탭에서 지운 링크를 복사해 주지 않게
    sync() { if (!client.busy) rec = load(); return client; },
    // 이 리포트의 숫자와 주어진 이름 · 신호 표시로 링크를 만들거나 바꾼다 → 주소 또는 null
    save: async ({ name = null, listed = false } = {}) => ((await run('make', () => put({ name, listed }))) ? client.url() : null),
    // 링크를 지운다 → 지웠으면 true
    remove: () => run('remove', erase),
    // 지난 일의 안내를 치운다 (요청하지 않는다)
    clear() { if (!client.busy) { client.error = null; client.removed = false; } },
    start() {
      if (!base) return client;
      rec = load();
      events?.addEventListener?.('storage', (e) => {
        if ((e.key !== store && e.key !== null) || client.busy) return;
        const next = load();
        if (JSON.stringify(next) === JSON.stringify(rec)) return;
        rec = next; client.clear(); changed();
      });
      return client;
    },
  };
  return client;
}
