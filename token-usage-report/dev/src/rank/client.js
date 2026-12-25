// 랭킹 클라이언트 (SPEC §8 · A.10, 서버 안내서 token-usage-ranking/CLIENT.md).
// 네트워크 API 는 이 파일에서만 쓴다(tools/rules.test.mjs). 요청은 api() 한 곳에서만 나가고, 문(gate)은 사용자가 시킨 일 하나를 하는 동안만 열린다.
//
// 지키는 약속 (바꾸면 tools/rank.test.mjs 와 rank.e2e.mjs 가 잡는다)
//   1. 사용량은 이 리포트를 보며 단추를 눌렀을 때만 나간다: consent()(처음 참여) · update()(보관된 숫자를 이 리포트의 숫자로 바꾸기).
//      리포트를 열기만 해서는 보내지 않는다. 전에 참여한 브라우저도 마찬가지다: 그때는 랭킹 화면을 열 때 순위만 묻는다(check: GET, 읽기 토큰).
//      Chrome 에서는 이 컴퓨터의 HTML 파일들이 저장소를 함께 쓴다. 다른 사람의 리포트를 열어도 그 숫자가 내 이름표로 나가면 안 된다.
//   2. 설치 ID 는 브라우저에 하나다. 일을 시작할 때마다 저장소를 다시 읽고, 한 번에 한 탭만 일한다(navigator.locks, 없으면 보낸 뒤에 다시 확인한다).
//      한 탭에서 철회하면 다른 탭은 그 ID 로 더는 보내지 않는다.
//   3. "지웠다"는 말은 204 를 받은 뒤에만 한다. 실패하면 ID 를 그대로 두고, 다음에 열 때 삭제부터 다시 한다(DELETE 에는 사용량이 없다).
//   동의 전에는 아무 요청도 하지 않는다. 서버 주소가 없는 리포트에서는 기능 자체가 꺼진다. #rank=mock 은 네트워크와 저장소를 건드리지 않는다.
//
// 다른 모듈과의 약속 (SPEC A.10) — 순위 정보는 동의한 사람에게만 보인다:
//   app.rank.stats 는 "이 리포트의 숫자"로 낸 순위다. 보관된 숫자가 이 리포트의 것이 아니면(다른 리포트 · 예전 리포트) null 이다.
//     스토리 · 카드 · 배지는 stats 만 읽는다. 랭킹 화면만 standing(이 브라우저가 보관시킨 숫자의 순위)을 읽는다.
//     순위는 30일 합계 하나로 정해지므로, 보관된 합계가 이 리포트의 합계와 같으면 이 리포트의 순위다.
//     stats = { top, lo, hi, basis, participants, sample, tokens, models: [{ model, share, users }], asOf, minGroup }
//       top = 상위 비율(0..1, 작을수록 높은 순위) · lo, hi = 그 띠 · basis = 'prior'(공개 수치로 어림) | 'blend'(섞음) | 'empirical'(실측)
//       participants = 참여 설치 수(서버가 내림한다. 0 = 5개 미만) · share = 이름이 공개된 모델들의 토큰 가운데 비율 · tokens = 보관된 내 30일 합계
//       asOf = 공유 통계를 계산한 시각(ISO). 아직 없으면 null
//   상태가 바뀌면 버스로 'rank' { status, consented, stats } 를 낸다.
//   랭킹 화면만 쓰는 값: standing · current · sentOn · busy · error { code, during, retryAfter } · withdrawn · cached · host · reference · blocker() · preview() · own() · visit() · reset()
//     error.code: 'offline'(닿지 않음) · 'server' · 'rate'(429) · 'rejected'(보낼 수 없음) · 'gone'(서버에 내 자료가 없음) · 'left'(다른 탭에서 철회함)
//                 'pending'(철회했지만 아직 지워지지 않음) · 'storage'(ID 를 저장할 수 없음)
import { safeStorage } from '../app.js';
import { PUBLIC_SHARES, priorEstimate } from '../data/prior.js';
import { buildSubmission, checkSubmission, describeSubmission, formatSubmission, onlyFilled, ownShares, periodEnd, totalOf } from './payload.js';

export const STORE_PREFIX = 'token-voyage:rank:v2:';
const TIMEOUT_MS = 15000;
const SETTLE_MS = 60; // 새 ID 를 저장한 뒤 다시 읽기까지: 두 탭이 동시에 만들었으면 나중 것이 남고, 둘 다 그것을 쓴다
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BASES = ['prior', 'blend', 'empirical'];

// 서버 주소: https 만 받는다(이 컴퓨터 안의 개발 서버는 http 도). 계정·질의·조각이 붙은 주소는 받지 않는다. 끝의 / 는 뗀다.
export function serviceUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let url;
  try { url = new URL(raw.trim()); } catch { return null; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return (url.origin + url.pathname).replace(/\/+$/, '');
}

function makeUuid(c) {
  if (typeof c?.randomUUID === 'function') return String(c.randomUUID()).toLowerCase();
  if (typeof c?.getRandomValues !== 'function') return null;
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
// 읽기 토큰 = 설치 ID 의 SHA-256(16진수). 순위를 읽을 수만 있다. 만들 수 없는 브라우저에서는 null (그때는 ID 로 읽는다).
async function readTokenOf(c, installId) {
  try {
    const buf = await c.subtle.digest('SHA-256', new TextEncoder().encode(installId));
    return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

// 서버의 답 → A.10 의 stats. 서버의 순위는 퍼센트(0.01..100)이고 화면의 약속은 비율(0..1)이다. 모양이 아니면 null.
export function mapStats(data) {
  const p = data?.you?.percentile;
  if (!p || !Number.isFinite(p.top)) return null;
  const share = (x) => Math.min(1, Math.max(0, x / 100));
  const top = share(p.top);
  return {
    top,
    lo: Math.min(top, Number.isFinite(p.low) ? share(p.low) : top),
    hi: Math.max(top, Number.isFinite(p.high) ? share(p.high) : top),
    basis: BASES.includes(p.basis) ? p.basis : 'prior',
    participants: count(data.participants),
    sample: count(p.sample),
    tokens: count(data.you.tokens),
    models: (Array.isArray(data.models) ? data.models : []).slice(0, 50)
      .filter((r) => r && typeof r.model === 'string' && r.model !== '' && Number.isFinite(r.share) && r.share > 0)
      .map((r) => ({ model: r.model.slice(0, 80), share: Math.min(1, r.share), users: count(r.users) })),
    asOf: isIso(data.generatedAt) ? data.generatedAt : null,
    minGroup: count(data.minGroup) || 5,
  };
}
// 저장해 둔 순위가 쓸 만한 모양인지 (저장소는 사용자가 고칠 수 있다)
function validStats(s) {
  const ok = s && typeof s === 'object' && [s.top, s.lo, s.hi, s.tokens].every(Number.isFinite) && BASES.includes(s.basis) && Array.isArray(s.models) && (s.asOf === null || isIso(s.asOf));
  return ok ? s : null;
}

// env 는 테스트가 끼우는 것: { fetch, storage, locks, events, now, crypto, setTimeout }
export function createRankClient(app, env = {}) {
  const mock = app.params?.rank === 'mock';
  const rawUrl = app.payload?.ranking?.url;
  const base = mock ? null : serviceUrl(rawUrl);
  if (!mock && rawUrl && !base) console.warn('[rank] ranking.url is not an https address: the ranking stays off');
  const storage = 'storage' in env ? env.storage : safeStorage();
  const locks = 'locks' in env ? env.locks : globalThis.navigator?.locks;
  const events = 'events' in env ? env.events : globalThis.window; // 다른 탭이 저장소를 바꾸면 'storage' 이벤트가 온다
  const now = env.now ?? (() => Date.now()); // 화면 그리기는 시계를 읽지 않지만(§3.2), 보낸 날짜를 적으려면 벽시계가 있어야 한다
  const cryptoObj = env.crypto ?? globalThis.crypto;
  const later = env.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const key = base ? STORE_PREFIX + base : null;

  let gate = false;   // 사용자가 시킨 일 하나를 하는 동안만 열린다
  let rec = null;     // 저장소의 기록 { installId, sentOn, standing, withdrawing } 의 사본. 일을 시작할 때마다 저장소에서 다시 읽는다.
  let visited = false;
  let chain = Promise.resolve();
  let body = null;    // 보낼 본문(자리 표시 ID). 리포트의 데이터는 바뀌지 않으므로 한 번만 만든다.
  const preview = () => (body ??= buildSubmission(app.payload));

  // ── 저장소
  function load() {
    if (!storage || !key) return null;
    try {
      const r = JSON.parse(storage.getItem(key) ?? 'null');
      if (!r || typeof r !== 'object' || typeof r.installId !== 'string' || !UUID_V4.test(r.installId)) return null;
      return { installId: r.installId, sentOn: DAY.test(r.sentOn ?? '') ? r.sentOn : null, standing: r.withdrawing === true ? null : validStats(r.standing), withdrawing: r.withdrawing === true };
    } catch { return null; }
  }
  function write(next) {
    try { storage.setItem(key, JSON.stringify(next)); return storage.getItem(key) != null; } catch { return false; }
  }
  // 이 ID 가 아직 참여 중일 때만 고친다: 그사이 철회한 기록을 되살리지 않는다
  function commit(id, changes) {
    const current = load();
    if (!current || current.installId !== id || current.withdrawing) return false;
    rec = { ...current, ...changes };
    return write(rec);
  }
  // 새 설치 ID. 요청보다 먼저 저장한다: 답을 못 받아도 나중에 지울 수 있어야 한다. 저장하지 못하면 보내지 않는다.
  async function join() {
    const installId = makeUuid(cryptoObj);
    if (!installId || !write({ installId, sentOn: null, standing: null, withdrawing: false })) return false;
    await new Promise((done) => { later(done, SETTLE_MS); });
    rec = load();
    return Boolean(rec) && !rec.withdrawing;
  }

  // ── 요청은 여기서만 나간다
  async function api(method, path, { token = null, json = null } = {}) {
    if (!gate || !base || mock) throw new Error('rank: no request without consent');
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (json != null) headers['Content-Type'] = 'application/json';
    let response;
    try {
      const options = { method, headers, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error' };
      if (json != null) options.body = json;
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') options.signal = AbortSignal.timeout(TIMEOUT_MS);
      response = env.fetch ? await env.fetch(base + path, options) : await fetch(base + path, options);
    } catch { return { status: 0, data: null, code: null, retryAfter: null }; } // 네트워크 오류 · 시간 초과
    let data = null;
    if (response.status !== 204) { try { data = await response.json(); } catch { data = null; } } // Cloudflare 가 낸 오류는 JSON 이 아닐 수 있다
    const retry = Number(response.headers?.get?.('Retry-After'));
    return { status: response.status, data, code: typeof data?.error?.code === 'string' ? data.error.code : null, retryAfter: Number.isFinite(retry) && retry > 0 ? Math.min(Math.ceil(retry), 86400) : null };
  }

  // 일은 한 번에 하나, 탭들 사이에서도 하나씩: 저장소를 읽고 → 보내고 → 저장하는 사이에 다른 탭이 끼어들지 못하게 한다.
  async function exclusive(job) {
    let started = false;
    const once = () => { started = true; return job(); };
    if (typeof locks?.request === 'function') {
      try { return await locks.request(key, once); } catch (e) { if (started) throw e; } // 잠금을 쓸 수 없는 문서: 잠금 없이 한다
    }
    return once();
  }
  function run(during, job) {
    chain = chain.then(() => exclusive(job)).catch((e) => { console.error('[rank]', e); fail('server', during); }).then(() => { gate = false; });
    return chain;
  }
  function begin(during) {
    client.busy = during; client.error = null; client.withdrawn = false;
    client.apply({ status: 'sending', ...(during === 'withdraw' ? { standing: null } : null) });
  }
  // 그사이 철회를 눌렀으면(busy 가 바뀌었으면) 앞선 일의 결과는 화면에 내지 않는다
  function fail(code, during, retryAfter = null) {
    if (client.busy !== during) return;
    client.busy = null; client.error = { code, during, retryAfter };
    client.apply({ status: 'error' });
  }
  function refuse(res, during) {
    if (res.status === 429) return fail('rate', during, res.retryAfter ?? 60);
    if (res.status === 0) return fail('offline', during);
    if (res.status >= 400 && res.status < 500) {
      // 우리 쪽 버그이거나 주소가 틀렸다. 개발자가 볼 수 있게 서버가 말한 이유를 남긴다(ID 는 적지 않는다).
      console.error('[rank] the service refused the request', res.status, res.code ?? '', String(res.data?.error?.message ?? '').slice(0, 200));
      return fail('rejected', during);
    }
    return fail('server', during);
  }
  // 저장소에 적힌 대로 화면을 맞춘다: 다른 탭에서 참여했거나 철회한 때, 지우다 만 것이 있을 때
  function settle(note = null) {
    rec = load();
    client.busy = null; client.cached = false; client.sentOn = rec?.sentOn ?? null;
    client.error = rec?.withdrawing ? { code: 'pending', during: 'withdraw', retryAfter: null } : !rec && note ? { code: note, during: 'update', retryAfter: null } : null;
    client.apply({ status: client.error ? 'error' : rec?.standing ? 'ready' : 'idle', consented: Boolean(rec), standing: rec?.standing ?? null });
  }
  function accept(res, during, id, changes = {}) {
    const standing = mapStats(res.data);
    if (!standing) return fail('server', during);
    if (client.busy !== during) return;
    if (!commit(id, { standing, ...changes })) return settle('left');
    client.busy = null; client.error = null; client.cached = false; client.sentOn = rec.sentOn;
    client.apply({ status: 'ready', consented: true, standing });
  }

  // 이 리포트의 숫자를 보낸다. consent() 와 update() 만 부른다.
  async function send(during) {
    rec = load();
    if (rec?.withdrawing) return settle();                    // 지우다 만 것이 있다: 그것부터 끝내야 한다
    if (!rec && during === 'update') return settle('left');   // 다른 탭에서 철회했다: 새로 동의해야 한다
    if (!rec && !(await join())) return fail('storage', during);
    if (client.busy !== during) return;
    const id = rec.installId;
    client.apply({ consented: true });
    gate = true;
    const res = await api('POST', '/v1/submissions', { json: formatSubmission({ ...preview(), installId: id }) });
    // 보내는 동안 다른 탭이 철회했거나 저장소가 비워졌다: 방금 보낸 것이 서버에 남지 않게 지운다
    const current = load();
    if (!current || current.installId !== id || current.withdrawing) {
      if (client.busy === 'withdraw') return;                 // 이 탭의 철회가 기다리고 있다: 바로 다음에 지운다
      const undone = await api('DELETE', '/v1/submissions', { token: id });
      if (undone.status !== 204 && !load()) write({ installId: id, sentOn: null, standing: null, withdrawing: true });
      return settle('left');
    }
    if (res.status === 200) return accept(res, during, id, { sentOn: new Date(now()).toISOString().slice(0, 10) });
    return refuse(res, during);
  }
  // 보관된 숫자의 순위를 묻는다. 사용량은 보내지 않는다.
  async function ask() {
    rec = load();
    if (!rec || rec.withdrawing) return settle('left');
    const id = rec.installId, token = await readTokenOf(cryptoObj, id);
    gate = true;
    const res = await api('GET', '/v1/stats', { token: token ?? id });
    if (res.status === 200) return accept(res, 'read', id);
    if (res.status === 403 && res.code === 'not_a_participant') { // 지워졌거나 처음부터 도착하지 않았다. 다시 보내지 않고, 새로 동의할지 묻는다.
      if (!commit(id, { standing: null, sentOn: null })) return settle('left');
      if (client.busy !== 'read') return;
      client.busy = null; client.sentOn = null; client.error = { code: 'gone', during: 'read', retryAfter: null };
      return client.apply({ status: 'error', consented: false, standing: null });
    }
    return refuse(res, 'read');
  }
  async function erase(id) {
    gate = true;
    const res = await api('DELETE', '/v1/submissions', { token: id });
    if (res.status !== 204) return refuse(res, 'withdraw');
    if (load()?.installId === id) { try { storage.removeItem(key); } catch { /* 지우지 못해도 다음에 열 때 삭제를 다시 확인한다 */ } }
    rec = null; client.busy = null; client.error = null; client.cached = false; client.sentOn = null; client.withdrawn = true;
    client.apply({ status: 'idle', consented: false, standing: null });
  }

  function mockStanding() {
    const tokens = totalOf(preview());
    return tokens > 0 ? { ...priorEstimate(tokens), basis: 'prior', participants: 0, sample: 0, tokens, models: [], asOf: null, minGroup: 5 } : null;
  }
  function submit(during) {
    if (client.busy || !client.available) return Promise.resolve();
    if (mock) {
      const standing = mockStanding();
      client.withdrawn = false; client.error = null;
      client.apply({ status: standing ? 'ready' : 'idle', consented: true, standing });
      return Promise.resolve();
    }
    const blocked = client.blocker();
    if (blocked) { client.error = { code: blocked, during, retryAfter: null }; client.apply({ status: 'error' }); return Promise.resolve(); }
    begin(during);
    return run(during, () => send(during));
  }

  const client = {
    available: Boolean(base) || mock, // 서버 주소가 주입됐거나 mock 일 때만 참여할 수 있다
    mock,
    consented: false,
    status: 'idle',                   // 'idle' | 'sending' | 'ready' | 'error'
    standing: null,                   // 이 브라우저가 보관시킨 숫자의 순위 (랭킹 화면만 읽는다)
    stats: null,                      // 그것이 이 리포트의 숫자일 때만 같은 값, 아니면 null
    sentOn: null,                     // 마지막으로 보낸 날 'YYYY-MM-DD' (UTC)
    busy: null,                       // 'consent' | 'update' | 'read' | 'withdraw' — 지금 하는 일
    error: null,                      // { code, during, retryAfter(초) }
    withdrawn: false,                 // 방금 204 를 받아 철회를 마쳤다
    cached: false,                    // standing 이 지난번에 보관한 것이다(이번에 새로 받지 못했다)
    host: base ? new URL(base).host : null, // 자료가 가는 곳(화면에 적는다)
    // 공개 리더보드의 모델 비율(참여자 자료가 아니다): 참여자 통계가 아직 없을 때 화면이 "공개 리더보드 기준"이라고 밝히고 보여 준다.
    reference: { asOf: PUBLIC_SHARES.asOf, models: PUBLIC_SHARES.models.map(({ model, share }) => ({ model, share })), source: PUBLIC_SHARES.modelsSourceShort },
    // 보관된 숫자가 이 리포트의 것인가
    get current() { return Boolean(client.standing) && client.standing.tokens === totalOf(preview()); },
    // 보낼 자료 그대로 (설치 ID 자리에는 자리 표시가 들어 있다). 고치지 말 것.
    payload: () => preview(),
    // 화면용: 보낼 JSON 글자와 크기 { text, bytes, total, models, until(30일이 끝나는 날) }
    preview() { const b = preview(); return { text: formatSubmission(b), until: periodEnd(app.payload), ...describeSubmission(b) }; },
    own: () => ownShares(preview()),
    // 지금 보낼 수 없는 이유: 'off' · 'empty'(지난 30일 사용량 없음) · 'storage' · 'unsupported'(ID 를 만들 수 없음) · 'rejected' · null
    blocker() {
      if (!client.available) return 'off';
      if (totalOf(preview()) === 0) return onlyFilled(app.payload) ? 'filled' : 'empty'; // 'filled': 그 30일은 통계로 채운 값뿐이라 보내지 않는다
      if (mock) return null;
      if (!storage) return 'storage'; // ID 를 남길 수 없으면 나중에 지울 수 없다
      if (!rec && typeof cryptoObj?.randomUUID !== 'function' && typeof cryptoObj?.getRandomValues !== 'function') return 'unsupported';
      return checkSubmission(preview()).length ? 'rejected' : null;
    },
    // 상태를 바꾸고 알린다. 이 모듈만 부른다(테스트는 순위를 흉내 낼 때 쓴다).
    apply(next) {
      if ('status' in next) client.status = next.status;
      if ('consented' in next) client.consented = Boolean(next.consented);
      if ('standing' in next) client.standing = client.consented || mock ? next.standing : null; // 동의 없이는 순위 정보를 두지 않는다
      client.stats = client.current ? client.standing : null;
      app.bus.emit('rank', { status: client.status, consented: client.consented, stats: client.stats });
    },
    // 참여한다: 화면에 보인 이 리포트의 숫자를 보낸다. 동의 단추만 부른다. 던지지 않는다.
    consent: () => submit('consent'),
    // 보관된 숫자를 이 리포트의 숫자로 바꾼다. 그 단추만 부른다.
    update: () => submit('update'),
    // 보관된 숫자의 순위를 다시 묻는다 (사용량은 보내지 않는다)
    check() {
      if (mock || !client.available || client.busy || !rec) return Promise.resolve();
      if (rec.withdrawing) return client.withdraw();
      begin('read');
      return run('read', ask);
    },
    // 랭킹 화면을 열었다: 전에 참여한 브라우저면 한 번 묻는다. 고정 화면(#freeze=1: 도구·스크린샷)에서는 요청하지 않는다.
    visit() {
      if (visited || app.frozen) return Promise.resolve();
      visited = true;
      return client.check();
    },
    // 철회: 서버에서 지운 뒤(204) ID 를 잊는다. 순위 정보는 누르는 즉시 모든 탭에서 내린다.
    withdraw() {
      if (client.busy === 'withdraw') return chain;
      if (mock) {
        client.error = null; client.withdrawn = Boolean(client.consented || client.standing);
        client.apply({ status: 'idle', consented: false, standing: null });
        return Promise.resolve();
      }
      const target = load() ?? rec; // 저장소가 비워졌어도 이 탭이 ID 를 알고 있으면 그것으로 지운다
      if (!target) { settle('left'); return Promise.resolve(); }
      rec = { installId: target.installId, sentOn: null, standing: null, withdrawing: true };
      write(rec); // 이제부터 어느 탭도 보내지 않는다. 다음에 열어도 삭제부터 끝낸다.
      begin('withdraw');
      return run('withdraw', () => erase(target.installId));
    },
    // 철회 안내나 오류 안내를 닫는다 (요청하지 않는다).
    reset() {
      if (client.busy) return;
      client.withdrawn = false; client.error = null;
      client.apply({ status: client.standing ? 'ready' : 'idle' });
    },
    // 저장된 동의가 있으면 이어 간다. init 이 한 번 부른다. 사용량은 보내지 않는다.
    start() {
      if (mock) { client.standing = mockStanding(); client.stats = client.standing; client.status = client.standing ? 'ready' : 'idle'; return client; }
      if (!client.available) return client;
      rec = load();
      if (rec) {
        client.consented = true; client.sentOn = rec.sentOn;
        client.standing = rec.standing; client.stats = client.current ? rec.standing : null; client.cached = Boolean(rec.standing);
        client.status = rec.standing ? 'ready' : 'idle';
        if (rec.withdrawing) { // 철회를 눌렀지만 지워지지 않았다: 다른 모듈이 뜬 뒤에 삭제를 끝낸다
          client.error = { code: 'pending', during: 'withdraw', retryAfter: null }; client.status = 'error';
          if (!app.frozen) later(() => { client.withdraw(); }, 0);
        }
      }
      events?.addEventListener?.('storage', (e) => {
        if ((e.key !== key && e.key !== null) || client.busy) return; // 일하는 중이면 끝날 때 저장소를 다시 본다
        const before = client.consented, next = load();
        if (JSON.stringify(next) === JSON.stringify(rec)) return;
        if (next) client.withdrawn = false;
        settle(before ? 'left' : null);
      });
      return client;
    },
  };
  return client;
}

export function init(app) { app.rank = createRankClient(app).start(); }
