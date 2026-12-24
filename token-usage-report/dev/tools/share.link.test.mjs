// 공유 링크 테스트: 올릴 자료(share/payload.js) · 클라이언트(share/client.js) · 복사(share/copy.js).
// 네트워크 · 저장소 · 잠금 · 클립보드는 모두 가짜를 끼운다: 이 파일은 어떤 요청도 하지 않는다. 화면은 tools/share.e2e.mjs 가 진짜 브라우저로 본다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
let P, C, COPY, APP;
before(async () => {
  generateI18n(root);
  P = await import('../src/share/payload.js'); C = await import('../src/share/client.js'); COPY = await import('../src/share/copy.js'); APP = await import('../src/app.js');
});

const BASE = 'https://share.example.test';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const idOf = (key) => createHash('sha256').update(key).digest('base64url').slice(0, 16);
const makeApp = (data = 'medium', { url = BASE, hash = '#lang=en' } = {}) => APP.createApp({ payload: { ...(typeof data === 'string' ? load(data) : data), ranking: { url } }, params: APP.parseParams(hash), env: { languages: ['en-US'] } });

// ───────────────────────── 올릴 자료
test('payload: 합계는 리포트가 보여 주는 한 해 합계 그대로다 (네 가지 가상 데이터)', () => {
  for (const name of ['tiny', 'small', 'medium', 'huge']) {
    const app = makeApp(name), models = P.shareModels(app.modelAll);
    assert.equal(P.totalOf(models), app.modelAll.totals.total, name);
    assert.ok(models.length >= 1 && models.length <= 50, name);
    for (const m of models) { assert.deepEqual(Object.keys(m), ['model', 'tokens'], name); assert.ok(Number.isInteger(m.tokens) && m.tokens >= 1); }
    assert.equal(new Set(models.map((m) => m.model)).size, models.length, `${name}: 모델마다 한 줄`);
    assert.ok(models.every((m, i, a) => i === 0 || a[i - 1].tokens >= m.tokens), `${name}: 큰 것부터`);
  }
});
test('payload: 추정한 줄과 분류 안 된 토큰도 센다. 사람이 지은 이름은 other 가 되고, 50줄이 넘으면 other 로 모은다', () => {
  const day = (rows) => ({ year: '2026', today: '2026-12-23', days: { '2026-12-22': { codex: rows } } });
  const row = (m, i, extra = {}) => ({ m, i, o: 0, w: 0, r: 0, c: 0, ...extra });
  const few = P.shareModels(makeApp(day([row('claude-opus-5-5', 10), row('anthropic/claude-opus-5-5', 5, { est: true }), row('/Users/jane/secret.gguf', 3), row('gpt-6-sol', 1, { x: 6 })])).modelAll);
  assert.deepEqual(few, [{ model: 'claude-opus-5-5', tokens: 15 }, { model: 'gpt-6-sol', tokens: 7 }, { model: 'other', tokens: 3 }]);
  const many = Array.from({ length: 70 }, (_, k) => row(`gpt-${k + 1}`, 1000 - k));
  for (const extra of [[], [row('/tmp/x', 5)]]) {
    const rows = [...many, ...extra], models = P.shareModels(makeApp(day(rows)).modelAll);
    assert.equal(models.length, 50); assert.equal(P.totalOf(models), rows.reduce((n, r) => n + r.i, 0));
    assert.ok(models.some((m) => m.model === 'gpt-49') && !models.some((m) => m.model === 'gpt-50'));
  }
  const exact = P.shareModels(makeApp(day(many.slice(0, 50))).modelAll);
  assert.ok(exact.length === 50 && !exact.some((m) => m.model === 'other'), '딱 50개면 모을 것이 없다');
  assert.deepEqual(P.shareModels(makeApp({ year: '2026', days: {} }).modelAll), []);
});
test('payload: 이름의 규칙은 서버와 같다', () => {
  for (const [raw, name] of [['', null], ['   ', null], [null, null], ['  하늘  ', '하늘'], ['Ana  María', 'Ana María'], ['O’Neil & Co-op_1 ·', 'O’Neil & Co-op_1 ·'], ['하늘', '하늘'], ['가'.repeat(20), '가'.repeat(20)], ['𠮷'.repeat(20), '𠮷'.repeat(20)]]) assert.deepEqual(P.readName(raw), { name, ok: true }, String(raw));
  for (const raw of ['가'.repeat(21), 'a.com', 'http://x', 'a/b', 'me@x', '---', '&', '😀', 'a\u3164b', 'a\u200bb', '<b>', 'evil\uA4F8com', 'https\uA4FD\u3033\u3033evil', 'a\u02D0b', 'a\u2CC6b', 'a \u0338b']) assert.equal(P.readName(raw).ok, false, raw);
});

// ───────────────────────── 클라이언트
// 브라우저 하나: 탭들이 나눠 쓰는 저장소와 잠금. 서버 하나: 열쇠마다 한 줄.
function world({ locks = true, broken = false } = {}) {
  const map = new Map(), tabs = [], w = { map, calls: [], shares: new Map(), queue: [], hold: null };
  let tail = Promise.resolve();
  const reply = (status, body = null) => ({ status, json: async () => { if (body == null) throw new SyntaxError('not json'); return body; } });
  w.reply = reply;
  w.open = (data = 'medium', options = {}) => {
    const mine = [], tell = (key) => { for (const t of tabs) if (t !== mine) for (const fn of t) fn({ key }); };
    tabs.push(mine);
    const app = makeApp(data, options), events = [];
    app.bus.on('share', (e) => events.push(e.busy));
    const client = C.createShareClient(app, {
      storage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { if (broken) throw new Error('quota'); map.set(k, String(v)); tell(k); }, removeItem: (k) => { map.delete(k); tell(k); } },
      locks: locks ? { request: (_name, fn) => { const next = tail.then(fn); tail = next.catch(() => {}); return next; } } : undefined,
      events: { addEventListener: (_type, fn) => mine.push(fn) },
      setTimeout: (fn) => setImmediate(fn),
      fetch: async (url, request) => {
        w.calls.push({ url, ...request, body: request.body ? JSON.parse(request.body) : null, stored: map.get(C.STORE_PREFIX + BASE) ?? null });
        const key = request.headers.Authorization.replace('Bearer ', ''), next = w.queue.shift();
        if (w.hold) await w.hold;
        if (next) return next(key, request);
        if (request.method === 'DELETE') { w.shares.delete(key); return reply(204); }
        w.shares.set(key, JSON.parse(request.body));
        return reply(200, { id: idOf(key) });
      },
    }).start();
    return { app, client, events };
  };
  w.record = () => JSON.parse(map.get(C.STORE_PREFIX + BASE) ?? 'null');
  return w;
}
const down = () => { throw new TypeError('network down'); };

test('클라이언트: 서버 주소가 없거나 올릴 숫자가 없으면 기능이 없다. 웹 페이지에서도 없다', async () => {
  const w = world();
  for (const { client } of [w.open('medium', { url: '' }), w.open('medium', { url: 'http://share.example.test' }), w.open({ year: '2026', days: {} }), w.open('shared')]) {
    assert.equal(client.available, false);
    assert.equal(await client.save({ name: null, listed: false }), null);
  }
  assert.equal(w.calls.length, 0);
});

test('클라이언트: 누르기 전에는 요청도 저장도 없다. 만들면 열쇠가 먼저 저장되고, 본문은 세 항목뿐이다', async () => {
  const w = world(), { app, client, events } = w.open();
  assert.ok(client.available && !client.made && !client.current && client.url() === null);
  assert.deepEqual([w.calls.length, w.map.size], [0, 0]);
  const url = await client.save({ name: '하늘', listed: true });
  const [call] = w.calls, record = w.record();
  assert.equal(w.calls.length, 1);
  assert.deepEqual([call.method, call.url], ['POST', `${BASE}/v1/shares`]);
  assert.deepEqual([call.credentials, call.referrerPolicy, call.redirect, call.cache], ['omit', 'no-referrer', 'error', 'no-store']);
  assert.deepEqual(Object.keys(call.body), ['name', 'listed', 'models']);
  assert.deepEqual(call.body, { name: '하늘', listed: true, models: P.shareModels(app.modelAll) });
  assert.match(record.key, UUID);
  assert.equal(call.headers.Authorization, `Bearer ${record.key}`);
  assert.equal(JSON.parse(call.stored).key, record.key, '열쇠는 요청보다 먼저 저장한다');
  assert.deepEqual(record, { key: record.key, id: idOf(record.key), name: '하늘', listed: true, tokens: app.modelAll.totals.total, made: true });
  assert.equal(url, `${BASE}/s/${record.id}?l=en`);
  assert.ok(client.current && client.error === null && client.busy === null);
  assert.deepEqual(events, ['make', null]);
  assert.equal(JSON.stringify(client.link).includes(record.key), false, '열쇠는 화면에 내주지 않는다');
  app.settings.set('lang', 'ko', { persist: false });
  assert.equal(client.url(), `${BASE}/s/${record.id}?l=ko`, '주소의 언어는 지금 언어를 따른다');
  // 다시 열면 요청 없이 그 링크를 안다
  const again = w.open();
  assert.ok(again.client.made && again.client.current && again.client.url() === `${BASE}/s/${record.id}?l=en`);
  assert.equal(w.calls.length, 1);
});

test('클라이언트: 숫자가 달라져도 저절로 올리지 않는다. 다른 리포트를 열어도 내 링크는 그대로이고, 누르면 같은 주소에서 바뀐다', async () => {
  const w = world();
  const first = await w.open('small').client.save({ name: 'Ana', listed: true });
  const other = w.open('medium'), before = w.record();
  assert.ok(other.client.made && !other.client.current);
  other.client.sync();
  assert.deepEqual([w.calls.length, w.record()], [1, before]);
  assert.equal(await other.client.save({ name: 'Ana', listed: false }), first, '열쇠가 같으면 주소도 같다');
  assert.ok(other.client.current);
  assert.deepEqual([w.shares.size, w.record().key, w.record().listed], [1, before.key, false]);
});

test('클라이언트: 저장할 수 없으면 보내지 않는다', async () => {
  const w = world({ broken: true }), { client } = w.open();
  assert.equal(await client.save(), null);
  assert.deepEqual([client.error, w.calls.length, client.link], [{ code: 'storage', during: 'make' }, 0, null]);
});

test('클라이언트: 오류마다 이름이 있다. 서버가 분명히 거절하면 남는 것이 없고, 답을 못 받으면 열쇠를 지킨다', async (t) => {
  const seen = []; t.mock.method(console, 'error', (...a) => seen.push(a.join(' ')));
  for (const [status, code, said = 'x'] of [[429, 'rate'], [422, 'rejected'], [403, 'rejected'], [403, 'blocked', 'link_blocked']]) {
    const w = world(), { client } = w.open();
    w.queue.push(() => w.reply(status, { error: { code: said, message: 'y' } }));
    assert.equal(await client.save(), null);
    assert.deepEqual([client.error, client.link, w.record()], [{ code, during: 'make' }, null, null], String(status));
  }
  for (const [answer, code] of [[down, 'offline'], [(w) => w.reply(500), 'server'], [(w) => w.reply(200, { id: '../evil' }), 'server'], [(w) => w.reply(200), 'server']]) {
    const w = world(), { client } = w.open();
    w.queue.push(() => answer(w));
    assert.equal(await client.save(), null);
    const kept = w.record();
    assert.deepEqual([client.error.code, client.made, client.url(), kept.made], [code, false, null, false], '열리는지 알 수 없는 링크');
    assert.ok(await client.save()); // 다시 누르면 같은 열쇠로 만든다
    assert.deepEqual([w.record().key, w.record().made, client.error], [kept.key, true, null]);
  }
  assert.equal(seen.length, 2, '거절한 까닭은 개발자 도구에 남긴다 (422 · 403)');
  assert.equal(seen.some((s) => UUID.test(s) || /Bearer/.test(s)), false);
});

test('클라이언트: 바꾸다 실패하면 전에 있던 링크가 그대로 남는다', async () => {
  const w = world(), { client } = w.open();
  const url = await client.save({ name: 'Ana', listed: false }), before = w.record();
  for (const answer of [down, () => w.reply(429)]) {
    w.queue.push(answer);
    assert.equal(await client.save({ name: 'Bea', listed: true }), null);
    assert.deepEqual([client.url(), client.link.name, w.record()], [url, 'Ana', before]);
  }
});

test('클라이언트: 지웠다는 말은 204 뒤에만. 답을 못 받으면 그 주소를 더는 복사해 주지 않고, 다시 지울 수 있다', async () => {
  const w = world(), { client } = w.open();
  await client.save({ name: 'Ana' });
  const { key } = w.record();
  w.queue.push(() => w.reply(429));
  assert.equal(await client.remove(), false);
  assert.ok(client.made && !client.removed && client.error.code === 'rate', '분명히 거절당했으면 링크는 그대로 있다');
  w.queue.push(down);
  assert.equal(await client.remove(), false);
  assert.deepEqual([client.removed, client.url(), client.link.name, w.record().key], [false, null, 'Ana', key]);
  assert.equal(await client.remove(), true);
  assert.deepEqual([client.removed, client.link, w.record(), w.shares.size], [true, null, null, 0]);
  assert.ok(w.calls.filter((c) => c.method === 'DELETE').every((c) => c.headers.Authorization === `Bearer ${key}` && c.body === null));
  await client.save();
  assert.notEqual(w.record().key, key, '지운 뒤에 만들면 새 열쇠, 새 주소다');
});

test('클라이언트: 탭 둘. 동시에 눌러도 링크는 하나, 한 탭에서 지우면 다른 탭도 안다', async () => {
  for (const locks of [true, false]) {
    const w = world({ locks }), a = w.open(), b = w.open();
    const urls = await Promise.all([a.client.save(), b.client.save()]);
    assert.deepEqual([urls[0] === urls[1], w.shares.size], [true, 1], `잠금 ${locks}`);
    assert.ok(a.client.sync().made && b.client.sync().made);
    await a.client.remove();
    assert.deepEqual([b.client.made, b.client.sync().url()], [false, null]);
  }
});

test('클라이언트: 보내는 동안 다른 탭이 지웠으면 방금 올린 것도 지운다', async () => {
  const w = world({ locks: false }), { client } = w.open();
  let release; w.hold = new Promise((r) => { release = r; });
  const saving = client.save();
  while (!w.calls.length) await new Promise((r) => setImmediate(r));
  w.map.clear(); release();
  assert.equal(await saving, null);
  assert.deepEqual([w.calls.map((c) => c.method), w.shares.size, client.link], [['POST', 'DELETE'], 0, null]);
});

test('클라이언트: 저장소에 이상한 것이 있으면 링크가 없는 것으로 본다', () => {
  const key = '3f0e8a52-6c1d-4b7e-9a35-0d2c4e6f8a10';
  for (const [text, made] of [['{', false], ['null', false], ['{"key":"x"}', false], [JSON.stringify({ key, id: 'javascript:alert', made: true }), false], [JSON.stringify({ key, id: 'AbCdEf0123456789', made: 'yes' }), false], [JSON.stringify({ key, id: 'AbCdEf0123456789', made: true }), true]]) {
    const w = world(); w.map.set(C.STORE_PREFIX + BASE, text);
    assert.equal(w.open().client.made, made, text);
  }
});

// ───────────────────────── 복사
test('복사: 약속(Promise)을 받는 방법 → writeText 순서로 해 보고, 주소를 못 얻었으면 복사하지 않는다', async () => {
  const wrote = [];
  class Item { constructor(parts) { this.parts = parts; } }
  const board = (over = {}) => ({ clipboard: { write: async ([item]) => { wrote.push(['write', await (await item.parts['text/plain']).text()]); }, writeText: async (text) => { wrote.push(['text', text]); }, ...over } });
  const fail = async () => { throw new Error('NotAllowedError'); };
  const take = () => wrote.splice(0);
  assert.equal(await COPY.copyLink(Promise.resolve('https://a/1'), { nav: board(), scope: { ClipboardItem: Item } }), true); assert.deepEqual(take(), [['write', 'https://a/1']]);
  assert.equal(await COPY.copyLink('https://a/2', { nav: board(), scope: { ClipboardItem: Item } }), true); assert.deepEqual(take(), [['text', 'https://a/2']], '아는 주소는 바로 쓴다');
  assert.equal(await COPY.copyLink(Promise.resolve('https://a/3'), { nav: board({ write: fail }), scope: { ClipboardItem: Item } }), true); assert.deepEqual(take(), [['text', 'https://a/3']]);
  assert.equal(await COPY.copyLink(Promise.resolve('https://a/4'), { nav: board(), scope: {} }), true); assert.deepEqual(take(), [['text', 'https://a/4']]);
  assert.equal(await COPY.copyLink(Promise.resolve(null), { nav: board(), scope: { ClipboardItem: Item } }), false); assert.deepEqual(take(), []);
});
