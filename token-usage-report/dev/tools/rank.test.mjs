// 랭킹 모듈 테스트: 보낼 자료(rank/payload.js) · 사전 분포(data/prior.js) · 화면 숫자(rank/view.js) · 클라이언트(rank/client.js) · 패널(ui/panels/rank.js).
// 네트워크·저장소·잠금·시계는 모두 가짜를 끼운다: 이 파일은 어떤 요청도 하지 않는다. 데이터는 fixtures/ 의 가상 데이터와 여기서 지어낸 것뿐이다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';
import { installFakeDom } from './rank.dom.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
const source = (path) => readFileSync(join(root, path), 'utf8');
// 주석을 지운 소스 (줄 수는 그대로). 문자열 안의 // 는 이 모듈의 소스에 없다고 보고 단순하게 한다(주소는 'https:' 로 시작하므로 따로 지킨다).
const stripCode = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
let P, C, V, PRIOR_MOD, APP, PANEL;
before(async () => {
  generateI18n(root);
  P = await import('../src/rank/payload.js'); C = await import('../src/rank/client.js'); V = await import('../src/rank/view.js');
  PRIOR_MOD = await import('../src/data/prior.js'); APP = await import('../src/app.js'); PANEL = await import('../src/ui/panels/rank.js');
});

const bytesOf = (body) => new TextEncoder().encode(P.formatSubmission(body)).length;
const dayNumber = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 864e5);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const REAL_ID = '3f0e8a52-6c1d-4b7e-9a35-0d2c4e6f8a10';
// 가상 기록 한 줄: 네 가지 토큰의 합은 10n
const row = (m, n, extra = {}) => ({ m, i: n, o: n * 2, w: n * 3, r: n * 4, c: 1.23, ...extra });

// ───────────────────────── 보낼 자료
test('payload: 서버가 받는 두 항목만, 규칙에 맞게 (네 가지 가상 데이터)', () => {
  for (const name of ['tiny', 'small', 'medium', 'huge']) {
    const data = load(name), body = P.buildSubmission(data);
    assert.deepEqual(P.checkSubmission(body), [], name);
    assert.deepEqual(Object.keys(body), ['installId', 'models'], name);
    assert.equal(body.installId, P.PLACEHOLDER_ID);
    assert.ok(body.models.length >= 1 && body.models.length <= 50 && bytesOf(body) <= 16384, name);
    // 도구 이름 · 비용 · 날짜 · 토큰 종류 · 버전은 어디에도 없다
    for (const m of body.models) assert.deepEqual(Object.keys(m), ['model', 'tokens'], name);
    assert.equal(/\d{4}-\d{2}-\d{2}/.test(JSON.stringify(body.models)), false, name);
    assert.equal(new Set(body.models.map((m) => m.model)).size, body.models.length, `${name}: 모델마다 한 줄`);
    assert.ok(body.models.every((m, i, a) => i === 0 || a[i - 1].tokens >= m.tokens), `${name}: 큰 것부터`);
    // 지난 30일의 합계를 원본에서 직접 세어 견준다
    const end = dayNumber(data.today);
    let want = 0;
    for (const [date, agents] of Object.entries(data.days)) if (end - dayNumber(date) >= 0 && end - dayNumber(date) < 30) for (const rows of Object.values(agents)) for (const r of rows) if (!r.est) want += r.i + r.o + r.w + r.r;
    assert.equal(P.totalOf(body), want, name);
  }
});

test('payload: 30일의 경계 · est 행 · 분류 안 된 토큰(x) · 리포트 날짜 뒤의 기록 · 이상한 값', () => {
  const body = P.buildSubmission({
    today: '2026-12-23',
    days: {
      '2026-11-23': { claude: [row('claude-opus-5-5', 1e6)] },             // 31일째: 빠진다
      '2026-11-24': { claude: [row('claude-opus-5-5', 1)] },               // 30일째: 들어간다
      '2026-12-20': { claude: [row('claude-opus-5-5', 100), row('claude-opus-5-5', 5000, { est: true }), { m: 'claude-opus-5-5', i: 1, o: 1, w: 1, r: 1, x: 999, c: 4 }], codex: [row('anthropic/claude-opus-5-5-20260115', 10)] },
      '2026-12-21': { claude: [row('guessed-model', 7000, { est: true })] },
      '2026-12-22': { codex: [{ m: 'gpt-6.3-astra', i: 10.6, o: -5, w: 'x', r: null }], odd: 'text' },
      '2026-12-25': { claude: [row('claude-opus-5-5', 800)] },
      'not-a-date': { claude: [row('claude-opus-5-5', 800)] },
    },
  });
  assert.deepEqual(body.models, [{ model: 'claude-opus-5-5', tokens: 10 + 1000 + 4 + 100 }, { model: 'gpt-6.3-astra', tokens: 11 }], '도구가 달라도 같은 모델은 한 줄');
  // 날짜(today)가 없으면 마지막 기록 날짜부터 센다. 기록이 없으면 보낼 것이 없다.
  assert.equal(P.periodEnd({ days: { '2026-11-02': {} } }), '2026-11-02');
  // 한 해만 담은 리포트: 그 해가 지난 뒤에 만들면 30일은 12월 31일에 끝난다
  assert.equal(P.periodEnd({ year: '2026', today: '2026-12-24', days: {} }), '2026-12-24');
  assert.equal(P.periodEnd({ year: '2026', today: '2027-01-20', days: {} }), '2026-12-31');
  const dated = (date) => ({ [date]: { claude: [row('claude-opus-5-5', 1)] } });
  assert.equal(P.totalOf(P.buildSubmission({ year: '2026', today: '2027-01-20', days: { ...dated('2026-12-01'), ...dated('2026-12-02'), ...dated('2026-12-31'), ...dated('2027-01-05') } })), 20);
  assert.deepEqual(P.buildSubmission({ days: { '2026-11-02': { codex: [row('gpt-6.3-astra', 1)] } } }).models, [{ model: 'gpt-6.3-astra', tokens: 10 }]);
  const empty = P.buildSubmission({ today: '2026-12-23', days: {} });
  assert.deepEqual(empty.models, []);
  assert.deepEqual(P.checkSubmission(empty).map((i) => i.path), ['models']);
});

test('payload: 모델 이름 손질 — 사람이 지은 것으로 보이는 이름은 컴퓨터 밖으로 나가지 않는다', () => {
  for (const name of ['claude-opus-5-5', 'gpt-6.3-astra', 'gemini-3-pro-preview', 'gemini-3-pro-preview-customtools', 'kimi-for-coding', 'qwen3.8-coder', 'llama3:70b', 'claude-mythos-5-2', 'gpt-oss-120b', 'codex-auto-review']) assert.equal(P.cleanModel(name), name);
  for (const same of ['  Claude-Opus-5-5  ', 'anthropic/claude-opus-5-5-20260115', 'openrouter/anthropic/claude-opus-5-5', '[pi] Claude-Opus-5-5', 'claude-opus-5-5[1m]', 'us.anthropic.claude-opus-5-5-v1:0', 'claude-opus-5-5@20260115', 'bedrock/us.anthropic.claude-opus-5-5-20260115-v1:0'])
    assert.equal(P.cleanModel(same), 'claude-opus-5-5', same);
  assert.equal(P.cleanModel(''), 'other'); assert.equal(P.cleanModel(null), 'other'); assert.equal(P.cleanModel('   '), 'other');
  const leaks = [
    // 경로 · 주소 · 이메일 · 파일
    '/Users/jane/models/secret.gguf', '~/models/llama', 'C:\\models\\x', '../x', 'https://llm.corp.example/v1', 'www.example.com/model', 'llm.internal:8080/custom', '10.0.0.12:11434/llama', 'localhost:1234', 'jane.doe@corp.example', 'my private model', 'model.safetensors',
    // 파인튜닝 · 클라우드 자원 이름 · 배포 이름
    'ft:gpt-5:acme-corp:support:9xYz', 'arn:aws:bedrock:us-east-1:123456789012:inference-profile/acme', 'azure/jimin-private-deployment', 'azure/finance-gpt', 'projects/acme-secret', 'acme-corp/llama3-support', 'team/a/b/c/d/model',
    // 이름에서 드러나는 것
    'acme-secret-merger-llm', 'kim-minsu-finetune', 'jimin-macbook-pro', 'gpt-5-internal', 'my-llama', 'acme_ft_v2-lora',
    // 모양이 이름이 아닌 것
    'x'.repeat(90), 'id-1234567890123', 'weird<name>', 'a:b:c', '사내-모델'];
  for (const name of leaks) assert.equal(P.cleanModel(name), 'other', name);
  const body = P.buildSubmission({ today: '2026-12-23', days: { '2026-12-22': { codex: leaks.map((m) => row(m, 1)) } } });
  assert.deepEqual(body.models, [{ model: 'other', tokens: leaks.length * 10 }]);
  for (const word of ['jane', 'corp', 'acme', 'jimin', 'minsu', '10.0.0', 'localhost']) assert.equal(P.formatSubmission(body).includes(word), false, word);
});

test('payload: 50줄이 넘으면 작은 것부터 other 로 모으고, 합계는 그대로다', () => {
  const rows = Array.from({ length: 70 }, (_, k) => row(`gpt-${k + 1}`, 1000 - k));
  const data = { today: '2026-12-23', days: { '2026-12-22': { codex: [...rows, row('/tmp/x', 5)] } } };
  const body = P.buildSubmission(data), want = [...rows, row('x', 5)].reduce((n, r) => n + r.i * 10, 0);
  assert.equal(body.models.length, 50); assert.equal(P.totalOf(body), want);
  assert.deepEqual(P.checkSubmission(body), []);
  assert.equal(body.models.filter((m) => m.model === 'other').length, 1);
  assert.ok(body.models.some((m) => m.model === 'gpt-49') && !body.models.some((m) => m.model === 'gpt-50'));
  // 서버가 받는 가장 큰 수를 넘지 않는다
  const big = P.buildSubmission({ today: '2026-12-23', days: { '2026-12-22': { codex: [row('gpt-6', 9e14), row('gpt-6', 9e14)] } } });
  assert.deepEqual(big.models, [{ model: 'gpt-6', tokens: 1e15 }]);
});

test('payload: 스스로 하는 검사는 서버의 규칙을 따른다', () => {
  const good = { installId: REAL_ID, models: [{ model: 'claude-opus-5-5', tokens: 5 }] };
  const paths = (body) => P.checkSubmission(body).map((i) => i.path);
  assert.deepEqual(paths(good), []);
  for (const extra of ['v', 'client', 'asOf', 'last30', 'months', 'name']) assert.deepEqual(paths({ ...good, [extra]: 1 }), ['$'], extra);
  assert.deepEqual(paths({ models: good.models }), ['$']); assert.deepEqual(paths(null), ['$']);
  assert.deepEqual(paths({ ...good, installId: '3f0e8a52-6c1d-1b7e-9a35-0d2c4e6f8a10' }), ['installId'], 'UUID v1 은 받지 않는다');
  for (const models of [[], 'x', Array.from({ length: 51 }, () => good.models[0])]) assert.deepEqual(paths({ ...good, models }), ['models']);
  assert.deepEqual(paths({ ...good, models: [{ model: 'a', tokens: 1, agent: 'codex' }] }), ['models[0]']);
  for (const tokens of [0, -1, 1.5, 1e15 + 1, '5', NaN]) assert.deepEqual(paths({ ...good, models: [{ model: 'a', tokens }] }), ['models[0].tokens'], String(tokens));
  for (const model of ['', 'x'.repeat(81), 5]) assert.deepEqual(paths({ ...good, models: [{ model, tokens: 1 }] }), ['models[0].model']);
});

test('payload: 화면에 보여 주는 글자는 보내는 내용과 같다', () => {
  for (const name of ['tiny', 'medium', 'huge']) {
    const body = P.buildSubmission(load(name));
    assert.deepEqual(JSON.parse(P.formatSubmission(body)), body, name);
    assert.deepEqual(P.describeSubmission(body), { bytes: bytesOf(body), total: P.totalOf(body), models: body.models.length });
    // 자리 표시 ID 는 진짜 ID 와 길이가 같다: 적어 둔 크기가 실제로 나가는 크기다
    assert.equal(bytesOf({ ...body, installId: REAL_ID }), bytesOf(body));
    const own = P.ownShares(body);
    assert.ok(Math.abs(own.models.reduce((n, r) => n + r.share, 0) - 1) < 1e-9 && own.total === P.totalOf(body));
  }
  assert.deepEqual(JSON.parse(P.formatSubmission({ installId: REAL_ID, models: [] })), { installId: REAL_ID, models: [] });
  assert.deepEqual(P.ownShares({ models: [] }), { total: 0, models: [] });
});

// ───────────────────────── 사전 분포
test('prior: 서버와 같은 어림 (중앙값 10^9.7 · 표준편차 0.8 · 무게 30)', () => {
  const { PRIOR, PUBLIC_SHARES, priorEstimate, priorPercentile, priorSf } = PRIOR_MOD;
  assert.deepEqual([PRIOR.mu, PRIOR.sigma, PRIOR.weight, PRIOR.muShift], [9.7, 0.8, 30, 0.5]);
  // 서버 안내서(CLIENT.md)의 예: 30일에 48억 토큰 → 상위 51 % (27 % … 74 %)
  assert.deepEqual(priorEstimate(4.8e9), { top: 0.51, lo: 0.27, hi: 0.74 });
  const near = (tokens, want) => assert.ok(Math.abs(priorSf(tokens) - want) < 0.004, `${tokens}: ${priorSf(tokens)}`);
  near(10 ** 9.7, 0.5); near(17.4e9, 0.25); near(53e9, 0.1); near(104e9, 0.05); near(364e9, 0.01);
  let last = 1;
  for (const x of [0, 1, 1e3, 1e6, 1e8, 1e9, 5e9, 1e10, 1e11, 1e12, 1e14, 1e16]) {
    const e = priorEstimate(x);
    assert.ok(e.top <= last && e.lo <= e.top && e.top <= e.hi && e.lo >= 0.0001 && e.hi <= 1, `${x}: ${JSON.stringify(e)}`);
    last = e.top;
    const p = priorPercentile(x);
    assert.ok(p.lo <= p.p && p.p <= p.hi && p.p >= 0 && p.p <= 1);
    if (x > 0) assert.ok(Math.abs(p.p + priorSf(x) - 1) < 1e-12);
  }
  assert.equal(priorEstimate(1).top, 1, '서버처럼 정확히 100 % 가 될 수 있다');
  for (const q of PRIOR.quantiles) assert.ok(Math.abs(priorPercentile(q.tokens).p - q.p) < 1e-9, `분위수 ${q.p}`);
  assert.ok(PRIOR.source.length > 40 && /^\d{4}-\d{2}$/.test(PRIOR.asOf));
  // 공개 리더보드의 비율: 날짜와 출처가 있고, 합이 1 이고, 큰 것부터('other' 는 맨 뒤)
  assert.match(PUBLIC_SHARES.asOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(PUBLIC_SHARES.modelsSource, /https:\/\//);
  const list = PUBLIC_SHARES.models;
  assert.ok(Math.abs(list.reduce((n, r) => n + r.share, 0) - 1) < 1e-9);
  assert.equal(list.at(-1).model, 'other');
  assert.ok(list.slice(0, -1).every((r, i, a) => r.source && r.share > 0 && (i === 0 || a[i - 1].share >= r.share)));
  assert.equal(new Set(list.map((r) => r.model)).size, list.length);
});

// ───────────────────────── 화면 숫자
test('view: 순위는 띠와 함께, 추정인 동안은 정수 퍼센트, 1 % … 99 %', () => {
  const view = (top, lo, hi, basis) => V.percentView({ top, lo, hi, basis });
  assert.deepEqual(view(0.5094, 0.2737, 0.7417, 'prior'), { top: 0.51, lo: 0.27, hi: 0.74, digits: 0, estimate: true, edge: false });
  assert.deepEqual(view(0.0001, 0.0001, 0.0042, 'prior'), { top: 0.01, lo: 0.01, hi: 0.01, digits: 0, estimate: true, edge: true });
  assert.deepEqual(view(0.9999, 0.9999, 0.9999, 'prior'), { top: 0.99, lo: 0.99, hi: 0.99, digits: 0, estimate: true, edge: true });
  assert.deepEqual(view(0.5, 0.28, 0.71, 'blend'), { top: 0.5, lo: 0.28, hi: 0.71, digits: 0, estimate: true, edge: false });
  assert.deepEqual(view(0.123, 0.101, 0.152, 'blend').digits, 0, '섞은 값은 소수 자리를 보이지 않는다');
  assert.deepEqual(view(0.12, 0.1, 0.15, 'empirical'), { top: 0.12, lo: 0.1, hi: 0.15, digits: 0, estimate: false, edge: false });
  assert.deepEqual(view(0.123, 0.101, 0.152, 'empirical'), { top: 0.123, lo: 0.101, hi: 0.152, digits: 1, estimate: false, edge: false });
  // 실측이어도 1 % … 99 % 밖으로는 나가지 않는다
  assert.deepEqual(view(0.0004, 0.0001, 0.002, 'empirical'), { top: 0.01, lo: 0.01, hi: 0.01, digits: 0, estimate: false, edge: true });
  assert.deepEqual(view(0.012, 0.004, 0.021, 'empirical'), { top: 0.012, lo: 0.01, hi: 0.021, digits: 1, estimate: false, edge: false });
  assert.deepEqual(view(0.9991, 0.998, 0.9999, 'empirical'), { top: 0.99, lo: 0.99, hi: 0.99, digits: 0, estimate: false, edge: true });
  // 서버는 정확히 100 % 도 준다: '상위 100 %' 라고 적지 않는다
  assert.deepEqual(view(1, 0.98, 1, 'prior'), { top: 0.99, lo: 0.98, hi: 0.99, digits: 0, estimate: true, edge: false });
  assert.deepEqual(view(1, 1, 1, 'blend'), { top: 0.99, lo: 0.99, hi: 0.99, digits: 0, estimate: true, edge: true });
  // 약속 밖의 값이 와도 범위를 벗어난 숫자는 화면에 나가지 않는다
  assert.deepEqual(view(12, 8, 20, 'blend'), { top: 0.99, lo: 0.99, hi: 0.99, digits: 0, estimate: true, edge: true });
  assert.deepEqual(view(0.3, 0.6, 0.1, 'prior'), { top: 0.3, lo: 0.1, hi: 0.6, digits: 0, estimate: true, edge: false }, '양 끝이 뒤바뀌어도 구간을 숨기지 않는다');
  assert.equal(view(0.3, 0.3, 0.3, 'empirical').edge, false, '눈금 가운데의 한 점은 끝이 아니다: "거의 모든 참여자" 라고 말하지 않는다');
  assert.equal(V.percentView(null), null); assert.equal(V.percentView({ top: NaN }), null); assert.equal(V.percentView({}), null);
  assert.equal(view(0.3, 0.2, 0.4, undefined).estimate, true, '근거를 모르면 추정으로 적는다');
  assert.equal(view(0.3, undefined, 0.4, 'empirical'), null, '띠가 없는 순위는 숫자만으로 내지 않는다');
  assert.deepEqual(V.participantsView({ participants: 0 }), { few: true, n: 5 });
  assert.deepEqual(V.participantsView({ participants: 1200 }), { few: false, n: 1200 });
  assert.deepEqual(V.participantsView(null), { few: true, n: 5 });
  const app = { fmt: { percent: (x, digits) => `${(x * 100).toFixed(digits)}%` } };
  assert.deepEqual(V.percentTexts(app.fmt, view(0.123, 0.101, 0.152, 'empirical')), { top: '12.3%', lo: '10.1%', hi: '15.2%' });
  const rows = V.shareRows([{ model: 'other', share: 0.5 }, { model: 'a', share: 0.2 }, { model: 'b', share: 0.3 }, { model: 'zero', share: 0 }, { share: 1 }, null], 'model', { limit: 2, mine: [{ model: 'a', share: 1 }, { model: 'other', share: 1 }] });
  assert.deepEqual(rows.head.map((r) => r.id), ['b', 'a']); assert.deepEqual(rows.rest.map((r) => r.id), ['other']);
  assert.deepEqual([rows.head[1].mine, rows.head[0].mine, rows.rest[0].mine], [true, false, false]);
  assert.deepEqual(V.shareRows(undefined, 'model'), { head: [], rest: [] });
  assert.deepEqual([V.shareDigits(0.77), V.shareDigits(0.058), V.shareDigits(0.0995)], [0, 1, 0]);
});

// ───────────────────────── 클라이언트
const URL_BASE = 'https://rank.example.test';
const NOON = Date.UTC(2026, 11, 23, 12);
const PERCENTILE = { top: 51, low: 27, high: 74, basis: 'prior', sample: 10 };
// 서버의 답 (CLIENT.md 의 모양). 보관된 합계는 테스트마다 정한다.
const answerOf = (tokens, extra = {}) => ({
  generatedAt: '2026-12-23T03:17:00.000Z', participants: 10, you: { tokens, percentile: PERCENTILE },
  models: [{ model: 'claude-opus-5-5', tokens: 130000000000, share: 0.77, users: 10 }, { model: 'gpt-6.3-astra', tokens: 22000000000, share: 0.13, users: 5 }, { model: 'other', tokens: 7900000000, share: 0.046, users: 5 }],
  minGroup: 5, ...extra,
});
const FIRST = { generatedAt: null, participants: 0, models: [] };
const answer = (status, body, headers = {}) => () => ({
  status, headers: { get: (name) => Object.entries(headers).find(([k]) => k.toLowerCase() === String(name).toLowerCase())?.[1] ?? null },
  json: async () => { if (body === undefined) throw new SyntaxError('not json'); return body; },
});
// 서버처럼 답한다: 받은 숫자의 합계를 you.tokens 로 돌려준다
const stored = (extra = {}) => (call) => answer(200, answerOf(JSON.parse(call.body).models.reduce((n, m) => n + m.tokens, 0), extra))();
const failure = (status, code, headers = {}) => answer(status, { error: { code, message: 'x' } }, headers);
// SHA-256 은 다른 스레드에서 돈다: 몇 바퀴를 돌면 끝날지 정해져 있지 않으므로, 도는 해시가 없어진 뒤부터 센다.
let hashing = 0;
const countedCrypto = { randomUUID: () => globalThis.crypto.randomUUID(), getRandomValues: (a) => globalThis.crypto.getRandomValues(a),
  subtle: { digest: (...args) => { hashing++; return globalThis.crypto.subtle.digest(...args).finally(() => { hashing--; }); } } };
const settle = async () => { for (let k = 0; k < 12; k = hashing ? 0 : k + 1) await new Promise((r) => setImmediate(r)); };

// 브라우저 하나: 탭들이 나눠 쓰는 저장소와 잠금. 한 탭이 저장소를 바꾸면 다른 탭들에 'storage' 이벤트가 간다.
function makeBrowser({ broken = false, locks = true } = {}) {
  const map = new Map(), tabs = [];
  const held = new Map(); // 이름 → 줄 선 일들의 끝
  return {
    map, tabs, delayed: false, late: [],
    tab() {
      const listeners = [];
      const tell = (key, newValue) => { for (const other of tabs) if (other !== listeners) { const send = () => other.forEach((fn) => fn({ key, newValue })); if (this.delayed) this.late.push(send); else send(); } };
      tabs.push(listeners);
      return {
        storage: { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { if (broken) throw new Error('quota'); map.set(k, String(v)); tell(k, String(v)); }, removeItem: (k) => { map.delete(k); tell(k, null); } },
        events: { addEventListener: (type, fn) => { assert.equal(type, 'storage'); listeners.push(fn); } },
        locks: locks ? { request: (name, fn) => { const next = (held.get(name) ?? Promise.resolve()).then(() => fn({ name })); held.set(name, next.catch(() => {})); return next; } } : undefined,
      };
    },
  };
}
// 탭 하나. open() 을 부를 때마다 그 브라우저에서 리포트를 새로 연 것이다.
function open({ data = 'medium', url = URL_BASE, hash = '#lang=en', browser = makeBrowser(), now = NOON, frozen = false, crypto = countedCrypto, storage } = {}) {
  const payload = { ...(typeof data === 'string' ? load(data) : data), ranking: { url } };
  const tab = browser.tab();
  const h = { calls: [], queue: [], timers: [], clock: { t: now }, browser, payload, events: [] };
  h.env = {
    ...tab, ...(storage === undefined ? {} : { storage }), crypto, now: () => h.clock.t,
    fetch: async (target, options) => {
      const call = { url: target, ...options, savedAtRequest: [...browser.map.values()] };
      h.calls.push(call);
      const next = h.queue.shift();
      if (!next) throw new TypeError('network down');
      return next(call);
    },
    setTimeout: (fn, ms) => { if (ms === 60) return setImmediate(fn); h.timers.push({ fn, ms }); return h.timers.length; }, // 60 = 새 ID 를 다시 읽기까지
  };
  h.app = APP.createApp({ payload, params: APP.parseParams(hash + (frozen ? '&freeze=1' : '')), env: { languages: ['en-US'], timeZone: 'UTC', storage: null } });
  h.app.bus.on('rank', (e) => h.events.push({ status: e.status, consented: e.consented, has: Boolean(e.stats) }));
  h.app.rank = h.rank = C.createRankClient(h.app, h.env).start();
  h.fire = async () => { for (const tm of h.timers.splice(0)) tm.fn(); await settle(); };
  h.record = () => { const raw = browser.map.get(C.STORE_PREFIX + url); return raw ? JSON.parse(raw) : null; };
  h.state = () => [h.rank.status, h.rank.consented, h.rank.error?.code ?? null];
  return h;
}
const methods = (h) => h.calls.map((c) => c.method).join(' ');
const totalFor = (name) => P.totalOf(P.buildSubmission(load(name)));
const quiet = async (fn) => { const original = console.error, logged = []; console.error = (...args) => logged.push(args.join(' ')); try { await fn(); } finally { console.error = original; } return logged; };

test('client: 서버 주소는 https 만 (이 컴퓨터의 개발 서버는 http 도)', () => {
  assert.equal(C.serviceUrl('https://rank.example.test/'), 'https://rank.example.test');
  assert.equal(C.serviceUrl(' https://rank.example.test/api// '), 'https://rank.example.test/api');
  assert.equal(C.serviceUrl('http://127.0.0.1:8811'), 'http://127.0.0.1:8811');
  assert.equal(C.serviceUrl('http://localhost:8811/'), 'http://localhost:8811');
  for (const bad of ['', null, undefined, 42, 'rank.example.test', 'http://rank.example.test', 'ftp://x', 'javascript:alert(1)', 'https://user:pw@rank.example.test', 'https://rank.example.test/?a=1', 'https://rank.example.test/#x', 'file:///etc/passwd'])
    assert.equal(C.serviceUrl(bad), null, String(bad));
});

test('client: 서버의 통계를 A.10 의 모양으로 옮긴다', () => {
  const s = C.mapStats(answerOf(4.8e9));
  assert.deepEqual(s, {
    top: 0.51, lo: 0.27, hi: 0.74, basis: 'prior', participants: 10, sample: 10, tokens: 4.8e9,
    models: [{ model: 'claude-opus-5-5', share: 0.77, users: 10 }, { model: 'gpt-6.3-astra', share: 0.13, users: 5 }, { model: 'other', share: 0.046, users: 5 }], asOf: '2026-12-23T03:17:00.000Z', minGroup: 5,
  });
  const first = C.mapStats(answerOf(5, FIRST));
  assert.deepEqual([first.asOf, first.participants, first.models], [null, 0, []]);
  // top · low · high 는 정확히 100 일 수 있다
  assert.deepEqual([C.mapStats(answerOf(5, { you: { tokens: 5, percentile: { top: 100, low: 100, high: 100, basis: 'prior', sample: 0 } } }))].map((x) => [x.top, x.lo, x.hi]), [[1, 1, 1]]);
  // 모양이 아닌 답은 통계가 아니다. 이상한 값은 걸러 낸다.
  for (const bad of [null, {}, { you: {} }, { you: { percentile: { top: 'x' } } }, 'text']) assert.equal(C.mapStats(bad), null);
  const odd = C.mapStats({ you: { tokens: -4, percentile: { top: 250, low: -3, high: 'x', basis: 'magic', sample: -1 } }, participants: 12.9, models: [{ model: '', share: 1 }, { model: 'm'.repeat(200), share: 3 }, { model: 'zero', share: 0 }, null], generatedAt: 'yesterday' });
  assert.deepEqual([odd.top, odd.lo, odd.hi, odd.basis, odd.participants, odd.asOf, odd.tokens], [1, 0, 1, 'prior', 12, null, 0]);
  assert.deepEqual(odd.models.map((r) => [r.model.length, r.share]), [[80, 1]]);
});

test('client: 서버 주소가 없는 리포트 — 기능이 꺼져 있고 아무것도 보내지 않는다', async () => {
  const warned = [], original = console.warn;
  console.warn = (...args) => warned.push(args.join(' '));
  try {
    for (const url of ['', 'http://not-secure.example', null]) {
      const h = open({ url });
      assert.equal(h.rank.available, false); assert.equal(h.rank.blocker(), 'off');
      for (const act of ['consent', 'update', 'check', 'visit', 'withdraw']) await h.rank[act]();
      await h.fire();
      assert.deepEqual([h.calls.length, h.rank.stats, h.rank.consented, h.browser.map.size], [0, null, false, 0]);
    }
  } finally { console.warn = original; }
  assert.equal(warned.length, 1, 'https 가 아닌 주소는 한 번 알린다');
});

test('client: 동의 전에는 어떤 요청도, 어떤 저장도 없다', async () => {
  const h = open();
  assert.deepEqual([h.rank.available, h.rank.mock, h.rank.consented, h.rank.status, h.rank.stats, h.rank.host], [true, false, false, 'idle', null, 'rank.example.test']);
  h.rank.payload(); h.rank.preview(); h.rank.blocker(); h.rank.own(); h.rank.reset();
  await h.rank.visit(); await h.rank.check(); await h.rank.withdraw(); await h.rank.update();
  assert.equal(h.rank.error?.code, 'left', '참여한 적이 없는 브라우저에서 "바꾸기"는 보내지 않는다');
  // 다른 모듈이 apply 로 "동의함"을 흉내 내도 요청은 나가지 않는다
  h.rank.apply({ status: 'ready', consented: true, standing: C.mapStats(answerOf(5)) });
  await h.rank.check(); await h.rank.visit(); await h.fire();
  assert.deepEqual([h.calls.length, h.browser.map.size, h.timers.length], [0, 0, 0]);
  // 동의 없이 온 순위는 버린다 (A.10)
  const again = open();
  again.rank.apply({ status: 'ready', consented: false, standing: C.mapStats(answerOf(totalFor('medium'))) });
  assert.deepEqual([again.rank.standing, again.rank.stats], [null, null]);
  assert.deepEqual(again.events, [{ status: 'ready', consented: false, has: false }]);
  // 소스: 요청은 api() 한 곳에서만 나가고, 그 첫 줄이 문을 확인한다. POST 는 send() 한 곳에만 있고, send 는 두 단추의 길에서만 불린다.
  const code = stripCode(source('src/rank/client.js'));
  const body = code.slice(code.indexOf('async function api('), code.indexOf('async function exclusive('));
  assert.equal((code.match(/\bfetch\s*\(/g) ?? []).length, 2, 'fetch 호출은 api() 안의 두 갈래(가짜/진짜)뿐');
  assert.equal((body.match(/\bfetch\s*\(/g) ?? []).length, 2);
  assert.match(body.split('\n')[1], /if \(!gate \|\| !base \|\| mock\) throw/);
  assert.equal((code.match(/'POST'/g) ?? []).length, 1);
  assert.equal((code.match(/\bsend\(/g) ?? []).length, 2, 'send 는 정의와 submit() 안의 한 번뿐');
  assert.equal((code.match(/\bsubmit\(/g) ?? []).length, 3, 'submit 은 정의와 consent · update 뿐');
  assert.equal(/XMLHttpRequest|WebSocket|EventSource|sendBeacon/.test(code), false);
});

test('client: 동의 → ID 를 먼저 저장하고 POST, 본문은 { installId, models } 뿐', async () => {
  const h = open();
  h.queue.push(stored());
  const done = h.rank.consent();
  assert.deepEqual([h.rank.status, h.rank.busy], ['sending', 'consent']);
  await done;
  assert.equal(methods(h), 'POST');
  const call = h.calls[0], sent = JSON.parse(call.body), rec = h.record();
  assert.equal(call.url, `${URL_BASE}/v1/submissions`);
  assert.deepEqual(call.headers, { 'Content-Type': 'application/json' }, '헤더는 Content-Type 하나뿐 (Authorization 없음)');
  assert.deepEqual([call.credentials, call.cache, call.referrerPolicy, call.redirect], ['omit', 'no-store', 'no-referrer', 'error']);
  assert.ok(call.signal instanceof AbortSignal);
  // 요청이 나갈 때 ID 는 이미 저장소에 있다
  assert.equal(JSON.parse(call.savedAtRequest[0]).installId, sent.installId);
  assert.match(sent.installId, UUID); assert.notEqual(sent.installId, P.PLACEHOLDER_ID);
  assert.deepEqual(Object.keys(sent), ['installId', 'models']);
  assert.deepEqual(P.checkSubmission(sent), []);
  // 보낸 것은 화면에 보여 준 것과 ID 만 다르다
  assert.deepEqual({ ...sent, installId: P.PLACEHOLDER_ID }, JSON.parse(h.rank.preview().text));
  assert.equal(call.body.length, h.rank.preview().bytes);
  assert.equal(call.body.replace(sent.installId, P.PLACEHOLDER_ID), h.rank.preview().text, '화면에 보여 준 글자 그대로 나간다');
  assert.equal(call.url.includes(sent.installId), false, 'ID 는 주소에 넣지 않는다');
  // 결과
  assert.deepEqual([...h.state(), h.rank.busy, h.rank.cached, h.rank.sentOn, h.rank.current], ['ready', true, null, null, false, '2026-12-23', true]);
  assert.equal(h.rank.stats.top, 0.51); assert.equal(h.rank.stats, h.rank.standing);
  assert.deepEqual(h.events.at(-1), { status: 'ready', consented: true, has: true });
  assert.deepEqual([rec.installId, rec.sentOn, rec.withdrawing, rec.standing.tokens], [sent.installId, '2026-12-23', false, totalFor('medium')]);
  assert.deepEqual(Object.keys(rec).sort(), ['installId', 'sentOn', 'standing', 'withdrawing']);
  assert.equal(h.timers.length, 0, '폴링하지 않는다');
});

test('client: 전에 참여한 브라우저에서 리포트를 열기만 해서는 아무것도 나가지 않는다', async () => {
  const a = open();
  a.queue.push(stored()); await a.rank.consent();
  const id = a.record().installId;
  // 며칠 뒤, 같은 브라우저에서 다시 연다: 부팅만으로는 요청이 없다. 보관한 순위가 보인다.
  const b = open({ browser: a.browser, now: NOON + 9 * 864e5 });
  await b.fire();
  assert.deepEqual([b.calls.length, b.timers.length, b.rank.status, b.rank.consented, b.rank.cached, b.rank.stats.top], [0, 0, 'ready', true, true, 0.51]);
  // 랭킹 화면을 열면 읽기 토큰으로 한 번 묻는다. 사용량도 ID 도 보내지 않는다.
  b.queue.push(answer(200, answerOf(totalFor('medium'), { participants: 25 })));
  await b.rank.visit(); await b.rank.visit();
  assert.equal(methods(b), 'GET');
  assert.deepEqual([b.calls[0].url, b.calls[0].body, b.calls[0].headers], [`${URL_BASE}/v1/stats`, undefined, { Authorization: `Bearer ${sha256(id)}` }]);
  assert.deepEqual([b.rank.stats.participants, b.rank.cached, b.rank.sentOn], [25, false, '2026-12-23'], '물어본 것은 보낸 날을 바꾸지 않는다');
  // "다시 확인"도 GET 이다
  b.queue.push(answer(200, answerOf(totalFor('medium')))); await b.rank.check();
  assert.equal(methods(b), 'GET GET');
  // 화면을 고정한 채(#freeze=1: 도구·스크린샷)로는 묻지 않는다
  const frozen = open({ browser: a.browser, frozen: true });
  await frozen.rank.visit(); await frozen.fire();
  assert.deepEqual([frozen.calls.length, frozen.rank.stats.top], [0, 0.51]);
});

test('client: 다른 사람의 리포트를 열어도 그 숫자는 나가지 않고, 내 순위를 그 리포트의 것처럼 보이지도 않는다', async () => {
  const mine = open({ data: 'medium' });
  mine.queue.push(stored()); await mine.rank.consent();
  const id = mine.record().installId;
  // 같은 브라우저(Chrome 은 HTML 파일들이 저장소를 함께 쓴다)에서 동료가 보내 준 리포트를 연다
  const other = open({ data: 'huge', browser: mine.browser });
  await other.fire();
  other.queue.push(answer(200, answerOf(totalFor('medium'))));
  await other.rank.visit();
  assert.equal(methods(other), 'GET');
  assert.deepEqual([other.rank.status, other.rank.current, other.rank.stats, other.rank.standing.tokens], ['ready', false, null, totalFor('medium')], '스토리 · 카드 · 배지가 읽는 stats 는 비어 있다');
  assert.ok(other.events.every((e) => e.has === false));
  // 바꾸기를 누르면 그때만, 화면에 보인 그대로 나간다
  other.queue.push(stored()); await other.rank.update();
  assert.equal(methods(other), 'GET POST');
  const sent = JSON.parse(other.calls[1].body);
  assert.deepEqual([sent.installId, { ...sent, installId: P.PLACEHOLDER_ID }], [id, JSON.parse(other.rank.preview().text)]);
  assert.deepEqual([other.rank.current, other.rank.stats.tokens], [true, totalFor('huge')]);
  // 먼저 열려 있던 탭도 이제 자기 리포트의 순위라고 하지 않는다
  assert.deepEqual([mine.rank.current, mine.rank.stats, mine.rank.standing.tokens], [false, null, totalFor('huge')]);
  assert.equal(mine.calls.length, 1);
});

test('client: 탭 두 개 — 설치 ID 는 하나, 서버의 줄도 하나', async () => {
  for (const locks of [true, false]) {
    const browser = makeBrowser({ locks }), a = open({ browser }), b = open({ browser });
    // 두 탭이 모두 동의 전 화면을 띄운 채로, 거의 동시에 누른다
    a.queue.push(stored()); b.queue.push(stored());
    await Promise.all([a.rank.consent(), b.rank.consent()]);
    const ids = [...a.calls, ...b.calls].map((c) => JSON.parse(c.body).installId);
    assert.equal(ids.length, 2); assert.equal(new Set(ids).size, 1, `잠금 ${locks}`);
    assert.equal(a.record().installId, ids[0]);
    // 한 탭에서 먼저 참여했고 다른 탭은 그 소식을 못 들은 채 눌렀을 때도 저장소의 ID 를 쓴다
    const quietBrowser = makeBrowser({ locks }); quietBrowser.delayed = true;
    const c = open({ browser: quietBrowser }), d = open({ browser: quietBrowser });
    c.queue.push(stored()); await c.rank.consent();
    d.queue.push(stored()); await d.rank.consent();
    assert.equal(JSON.parse(d.calls[0].body).installId, JSON.parse(c.calls[0].body).installId);
  }
  // 소식을 들은 탭은 참여한 화면으로 바뀐다
  const browser = makeBrowser(), a = open({ browser }), b = open({ browser });
  a.queue.push(stored()); await a.rank.consent();
  assert.deepEqual([...b.state(), b.rank.stats.top, b.calls.length], ['ready', true, null, 0.51, 0]);
});

test('client: 한 탭에서 철회하면 다른 탭은 그 ID 로 다시 보내지 않는다', async () => {
  for (const delayed of [false, true]) { // delayed: 'storage' 이벤트가 아직 오지 않은 탭
    const browser = makeBrowser(), a = open({ browser }), b = open({ browser });
    a.queue.push(stored()); await a.rank.consent();
    const id = a.record().installId;
    browser.delayed = delayed;
    a.queue.push(answer(204)); await a.rank.withdraw();
    assert.deepEqual([a.rank.withdrawn, browser.map.size], [true, 0]);
    if (!delayed) assert.deepEqual([b.rank.consented, b.rank.standing, b.rank.error.code], [false, null, 'left'], '다른 탭의 순위도 내려간다');
    await b.rank.check(); await b.rank.visit(); await b.rank.update();
    assert.equal(b.calls.length, 0, '요청 자체가 없다');
    assert.deepEqual([b.rank.consented, b.rank.standing, b.rank.stats, b.rank.error.code, browser.map.size], [false, null, null, 'left', 0]);
    // 다시 참여하려면 새로 동의해야 하고, 그때는 새 ID 다
    b.queue.push(stored()); await b.rank.consent();
    assert.notEqual(JSON.parse(b.calls[0].body).installId, id);
  }
});

test('client: 보내는 동안 다른 탭이 철회하면, 방금 보낸 것도 지운다', async () => {
  // 잠금이 없는 브라우저: 두 요청이 겹칠 수 있다. 철회의 DELETE 가 먼저 닿고 POST 가 나중에 닿으면 줄이 되살아난다.
  const browser = makeBrowser({ locks: false }), a = open({ browser }), b = open({ browser });
  a.queue.push(stored()); await a.rank.consent();
  const id = a.record().installId;
  let release;
  b.queue.push((call) => new Promise((done) => { release = () => done(stored()(call)); }), answer(204));
  const update = b.rank.update(); await settle();
  a.queue.push(answer(204)); await a.rank.withdraw();
  assert.equal(browser.map.size, 0);
  release(); await update;
  assert.equal(methods(b), 'POST DELETE');
  assert.equal(b.calls[1].headers.Authorization, `Bearer ${id}`);
  assert.deepEqual([b.rank.consented, b.rank.standing, b.rank.error.code, browser.map.size], [false, null, 'left', 0]);
  // 그 삭제가 실패하면 ID 를 되돌려 적어 두고 "아직 지워지지 않았다"고 한다
  const again = makeBrowser({ locks: false }), c = open({ browser: again }), d = open({ browser: again });
  c.queue.push(stored()); await c.rank.consent();
  d.queue.push((call) => new Promise((done) => { release = () => done(stored()(call)); }));
  const late = d.rank.update(); await settle();
  c.queue.push(answer(204)); await c.rank.withdraw();
  release(); await late;
  assert.deepEqual([d.record().withdrawing, d.rank.error, d.rank.standing], [true, { code: 'pending', during: 'withdraw', retryAfter: null }, null]);
  // 잠금이 있으면 철회는 다른 탭의 POST 가 끝난 뒤에 지운다: 순서가 뒤집히지 않는다
  const locked = makeBrowser(), e = open({ browser: locked }), f = open({ browser: locked });
  e.queue.push(stored()); await e.rank.consent();
  f.queue.push((call) => new Promise((done) => { release = () => done(stored()(call)); }), answer(204));
  const slow = f.rank.update(); await settle();
  e.queue.push(answer(204)); const gone = e.rank.withdraw(); await settle();
  assert.equal(methods(e), 'POST', '다른 탭이 보내는 동안에는 기다린다');
  release(); await slow; await gone;
  assert.deepEqual([methods(f), methods(e), locked.map.size, e.rank.withdrawn], ['POST DELETE', 'POST DELETE', 0, true]);
});

test('client: 순위를 묻는 동안 다른 탭이 철회하면, 그 답으로 기록을 되살리지 않는다', async () => {
  const browser = makeBrowser({ locks: false }), a = open({ browser }), b = open({ browser });
  a.queue.push(stored()); await a.rank.consent();
  let release;
  b.queue.push(() => new Promise((done) => { release = () => done(answer(200, answerOf(totalFor('medium')))()); }));
  const read = b.rank.check(); await settle();
  a.queue.push(answer(204)); await a.rank.withdraw();
  release(); await read;
  assert.equal(browser.map.size, 0, '철회한 ID 가 저장소에 다시 적히지 않는다');
  assert.deepEqual([b.rank.consented, b.rank.standing, b.rank.stats, b.rank.error.code], [false, null, null, 'left']);
});

test('client: 사용량이 없거나 ID 를 남길 수 없으면 보내지 않는다', async () => {
  const empty = open({ data: { today: '2026-12-23', days: { '2026-09-01': { claude: [row('claude-opus-5-5', 50)] } } } });
  assert.equal(empty.rank.blocker(), 'empty');
  await empty.rank.consent();
  assert.deepEqual([empty.calls.length, empty.rank.consented, empty.browser.map.size], [0, false, 0]);
  // 저장소가 없다(시크릿 창 등)
  const none = open({ storage: null });
  assert.equal(none.rank.blocker(), 'storage');
  await none.rank.consent();
  assert.deepEqual([none.calls.length, none.rank.consented, none.rank.status], [0, false, 'error']);
  // 저장소가 쓰기를 거부한다: ID 를 남기지 못했으므로 보내지 않는다
  const full = open({ browser: makeBrowser({ broken: true }) });
  await full.rank.consent();
  assert.deepEqual([full.calls.length, ...full.state()], [0, 'error', false, 'storage']);
  full.rank.reset();
  assert.deepEqual(full.state(), ['idle', false, null]);
  // 무작위 ID 를 만들 수 없는 브라우저
  const old = open({ crypto: {} });
  assert.equal(old.rank.blocker(), 'unsupported');
  await old.rank.consent();
  assert.equal(old.calls.length, 0);
  // randomUUID 가 없어도 getRandomValues 로 UUID v4 를 만든다. 읽기 토큰을 만들 수 없으면 ID 로 읽는다.
  const plain = open({ crypto: { getRandomValues: (a) => globalThis.crypto.getRandomValues(a) } });
  plain.queue.push(stored(), answer(200, answerOf(5))); await plain.rank.consent(); await plain.rank.check();
  assert.match(plain.record().installId, UUID);
  assert.deepEqual(plain.calls[1].headers, { Authorization: `Bearer ${plain.record().installId}` });
});

test('client: 실패 — 스스로 다시 보내지 않는다. ID 는 남아서 다시 하거나 지울 수 있다', async () => {
  // 닿지 않음: 숫자가 도착했을 수도 있으므로 ID 를 남긴다
  const off = open();
  await off.rank.consent();
  assert.deepEqual([methods(off), off.rank.status, off.rank.consented, off.rank.error, off.timers.length], ['POST', 'error', true, { code: 'offline', during: 'consent', retryAfter: null }, 0]);
  // 다시 열어도 보내지 않는다. 화면을 열면 묻기만 한다: 서버에 없으면 "참여하고 있지 않다", 다시 보내려면 새로 눌러야 한다.
  const back = open({ browser: off.browser });
  await back.fire();
  assert.equal(back.calls.length, 0);
  back.queue.push(failure(403, 'not_a_participant')); await back.rank.visit();
  assert.deepEqual([methods(back), back.rank.consented, back.rank.standing, back.rank.error], ['GET', false, null, { code: 'gone', during: 'read', retryAfter: null }]);
  back.queue.push(stored()); await back.rank.consent();
  assert.equal(JSON.parse(back.calls[1].body).installId, JSON.parse(off.calls[0].body).installId, '새 동의 뒤에는 같은 ID 를 써도 된다: 줄이 둘이 되지 않는다');
  // 429 · 500 · 모양이 아닌 답
  for (const [response, want] of [
    [failure(429, 'rate_limited', { 'Retry-After': '45' }), { code: 'rate', during: 'consent', retryAfter: 45 }], [failure(429, 'rate_limited'), { code: 'rate', during: 'consent', retryAfter: 60 }],
    [answer(500, undefined), { code: 'server', during: 'consent', retryAfter: null }], [answer(200, { hello: 'world' }), { code: 'server', during: 'consent', retryAfter: null }],
  ]) {
    const x = open();
    x.queue.push(response); await x.rank.consent();
    assert.deepEqual([x.rank.status, x.rank.error, x.rank.standing, x.timers.length, x.calls.length], ['error', want, null, 0, 1]);
    assert.match(x.record().installId, UUID);
  }
  // 묻기에 실패해도 보관한 순위는 남고, 지난번 것이라고 표시된다
  const h = open();
  h.queue.push(stored()); await h.rank.consent();
  const later = open({ browser: h.browser });
  await later.rank.visit();
  assert.deepEqual([...later.state(), later.rank.error.during, later.rank.stats.top, later.rank.cached], ['error', true, 'offline', 'read', 0.51, true]);
  // 서버가 본문을 거절(우리 쪽 버그): 이유는 콘솔에 남긴다(ID 는 적지 않는다)
  for (const [status, code] of [[400, 'invalid_json'], [413, 'payload_too_large'], [422, 'validation_failed'], [404, 'not_found'], [403, 'invalid_token']]) {
    const x = open();
    const logged = await quiet(async () => { x.queue.push(failure(status, code)); await x.rank.consent(); });
    assert.deepEqual([...x.state(), x.calls.length], ['error', true, 'rejected', 1], code);
    assert.equal(logged.length, 1); assert.equal(logged[0].includes(x.record().installId), false);
  }
});

test('client: 저장소가 망가져 있거나 첫 판의 기록이 남아 있으면 동의가 없는 것으로 본다', async () => {
  for (const [key, junk] of [[C.STORE_PREFIX + URL_BASE, '{'], [C.STORE_PREFIX + URL_BASE, 'null'], [C.STORE_PREFIX + URL_BASE, '{"installId":"nope"}'], [`token-voyage:rank:${URL_BASE}`, JSON.stringify({ v: 1, installId: REAL_ID })]]) {
    const browser = makeBrowser(); browser.map.set(key, junk);
    const x = open({ browser }); await x.rank.visit(); await x.fire();
    assert.deepEqual([x.rank.consented, x.rank.stats, x.calls.length], [false, null, 0], junk);
  }
  const browser = makeBrowser(); browser.map.set(C.STORE_PREFIX + URL_BASE, JSON.stringify({ installId: REAL_ID, sentOn: 'soon', standing: { top: 'x' } }));
  const x = open({ browser });
  assert.deepEqual([x.rank.consented, x.rank.standing, x.rank.sentOn, x.rank.status], [true, null, null, 'idle']);
});

test('client: 철회 — DELETE 가 204 를 준 뒤에야 ID 를 잊고 "지웠다"고 한다', async () => {
  const h = open();
  h.queue.push(stored()); await h.rank.consent();
  const id = h.record().installId;
  h.events.length = 0;
  h.queue.push(answer(204));
  const done = h.rank.withdraw();
  assert.deepEqual([h.rank.status, h.rank.busy, h.rank.standing, h.rank.withdrawn], ['sending', 'withdraw', null, false], '누르는 즉시 순위를 화면에서 내린다');
  assert.equal(h.record().withdrawing, true);
  await done;
  const call = h.calls[1];
  assert.deepEqual([call.url, call.method, call.body, call.headers], [`${URL_BASE}/v1/submissions`, 'DELETE', undefined, { Authorization: `Bearer ${id}` }], '삭제는 읽기 토큰이 아니라 ID 로');
  assert.deepEqual([...h.state(), h.rank.standing, h.rank.withdrawn, h.rank.busy, h.browser.map.size], ['idle', false, null, null, true, null, 0]);
  assert.deepEqual(h.events, [{ status: 'sending', consented: true, has: false }, { status: 'idle', consented: false, has: false }]);
  // 그 뒤로는 아무 요청도 없다
  await h.rank.check(); await h.rank.visit(); await h.fire();
  const next = open({ browser: h.browser }); await next.rank.visit(); await next.fire();
  assert.deepEqual([h.calls.length, next.calls.length], [2, 0]);
  // 다시 참여하면 새 ID
  h.queue.push(stored()); await h.rank.consent();
  assert.notEqual(JSON.parse(h.calls[2].body).installId, id);
});

test('client: 철회가 실패하면 ID 를 남기고, 지워질 때까지 아무것도 보내지 않는다', async () => {
  for (const [response, want] of [[null, { code: 'offline', during: 'withdraw', retryAfter: null }], [answer(500, undefined), { code: 'server', during: 'withdraw', retryAfter: null }], [failure(429, 'rate_limited', { 'Retry-After': '60' }), { code: 'rate', during: 'withdraw', retryAfter: 60 }]]) {
    const h = open();
    h.queue.push(stored()); await h.rank.consent();
    const id = h.record().installId;
    if (response) h.queue.push(response);
    await h.rank.withdraw();
    assert.deepEqual([h.rank.status, h.rank.error, h.rank.withdrawn, h.rank.standing, h.timers.length], ['error', want, false, null, 0]);
    assert.deepEqual([h.record().installId, h.record().withdrawing], [id, true]);
    // 이 상태에서는 동의도 바꾸기도 보내지 않는다
    await h.rank.consent(); await h.rank.update();
    assert.deepEqual([methods(h), h.rank.error.code, h.rank.error.during], ['POST DELETE', 'pending', 'withdraw']);
    // 다시 확인을 눌러도 삭제부터 끝낸다
    h.queue.push(answer(204)); await h.rank.check();
    assert.deepEqual([methods(h), h.rank.withdrawn, h.browser.map.size], ['POST DELETE DELETE', true, 0]);
  }
  // 지우지 못한 채 닫았다: 다음에 열면 삭제부터 끝낸다 (사용량은 보내지 않는다)
  const x = open();
  x.queue.push(stored()); await x.rank.consent(); await x.rank.withdraw();
  const y = open({ browser: x.browser });
  assert.deepEqual([y.rank.status, y.rank.error.code, y.rank.standing, y.calls.length], ['error', 'pending', null, 0]);
  y.queue.push(answer(204)); await y.fire();
  assert.deepEqual([methods(y), y.rank.withdrawn, y.browser.map.size], ['DELETE', true, 0]);
  assert.equal(x.rank.consented, false, '먼저 열려 있던 탭도 안다');
});

test('client: 보내는 중에 철회를 누르면 그 답을 받은 뒤에 지운다 (지운 뒤에 다시 저장되지 않게)', async () => {
  const h = open();
  let release;
  h.queue.push((call) => new Promise((resolve) => { release = () => resolve(stored()(call)); }), answer(204));
  const consent = h.rank.consent();
  await settle();
  assert.equal(methods(h), 'POST');
  const withdraw = h.rank.withdraw();
  await settle();
  assert.equal(methods(h), 'POST', 'POST 의 답이 오기 전에는 DELETE 를 보내지 않는다');
  release(); await consent; await withdraw;
  assert.equal(methods(h), 'POST DELETE');
  assert.deepEqual([...h.state(), h.rank.standing, h.rank.withdrawn, h.browser.map.size], ['idle', false, null, null, true, 0]);
});

test('client: #rank=mock — 네트워크와 저장소를 건드리지 않고 같은 화면을 보여 준다', async () => {
  const h = open({ hash: '#lang=en&rank=mock' });
  assert.deepEqual([h.rank.available, h.rank.mock, h.rank.status, h.rank.host], [true, true, 'ready', null]);
  const tokens = totalFor('medium'), want = { ...PRIOR_MOD.priorEstimate(tokens), basis: 'prior', participants: 0, sample: 0, tokens, models: [], asOf: null, minGroup: 5 };
  assert.deepEqual(h.rank.stats, want);
  await h.rank.visit(); await h.rank.check(); await h.rank.withdraw();
  assert.deepEqual([h.rank.stats, h.rank.withdrawn, h.rank.consented], [null, true, false]);
  h.rank.reset();
  assert.equal(h.rank.withdrawn, false);
  await h.rank.consent();
  assert.deepEqual([h.rank.status, h.rank.consented, h.rank.stats.basis], ['ready', true, 'prior']);
  await h.fire();
  assert.deepEqual([h.calls.length, h.browser.map.size], [0, 0]);
  // 지난 30일 자료가 없으면 mock 에도 순위가 없다
  const none = open({ hash: '#rank=mock', data: { today: '2026-12-23', days: {} } });
  assert.deepEqual([none.rank.stats, none.rank.status, none.rank.blocker()], [null, 'idle', 'empty']);
  // 공개 리더보드 목록(참여자 자료가 아님)은 stats 와 따로 둔다
  assert.equal(h.rank.reference.asOf, PRIOR_MOD.PUBLIC_SHARES.asOf);
  assert.deepEqual(Object.keys(h.rank.reference.models[0]), ['model', 'share']);
});

// ───────────────────────── 패널
// 패널을 가짜 DOM 에 그린다. 'rank' 이벤트가 오면 뼈대처럼 다시 그린다.
async function mount(h, lang = 'en') {
  const restore = installFakeDom();
  const said = [];
  let panel = null;
  h.app.settings.set('lang', lang);
  h.app.ui.attach({ registerPanel: (def) => { panel = def; }, panelOpen: () => 'rank', announce: (text) => said.push(text), toast() {}, openPanel: () => true, closePanel() {} });
  PANEL.init(h.app);
  const body = document.createElement('div');
  document.body.append(body);
  const draw = () => { body.textContent = ''; panel.render(body, h.app); };
  h.app.bus.on('rank', draw);
  draw();
  await settle();
  const view = {
    body, said, restore, draw, panel,
    get text() { return body.visibleText.replace(/\s+/g, ' ').trim(); },
    get all() { return body.textContent; },
    get screen() { return body.querySelector('.rank').className.replace('rank rank--', ''); },
    button: (key) => body.querySelector(`button[data-key="${key}"]`),
    // 눌러 볼 수 있는 단추들 (접힌 확인 상자 안의 것은 뺀다)
    keys: () => body.querySelectorAll('button').filter((b) => !b.hidden && !b.parentNode.parentNode.hidden).map((b) => b.dataset.key),
    percents: () => (body.visibleText.match(/\d+(?:[.,]\d+)?\s?%/g) ?? []),
    async press(key) { view.button(key).click(); await settle(); },
  };
  return view;
}
const RANKING_WORDS = /top \d|participants split|installs taking part|fewer than \d/i;

test('panel: 서버 주소가 없는 리포트 · 동의 전 — 순위 정보는 한 글자도 없다', async () => {
  const off = open({ url: '' }), a = await mount(off);
  try {
    assert.equal(a.screen, 'off');
    assert.match(a.text, /without a ranking service/);
    assert.deepEqual([a.keys(), a.percents()], [[], []]);
  } finally { a.restore(); }

  const h = open(), v = await mount(h);
  try {
    assert.equal(v.screen, 'intro');
    assert.deepEqual(v.percents(), [], '동의 전에는 퍼센트가 없다');
    assert.equal(RANKING_WORDS.test(v.text), false);
    for (const model of PRIOR_MOD.PUBLIC_SHARES.models.slice(1, 6)) assert.equal(v.all.replace(v.body.querySelector('pre').textContent, '').includes(model.model), false, '공개 리더보드 목록도 동의 전에는 보이지 않는다');
    // 보낼 JSON 전체가 처음부터 펼쳐져 있고, 단추보다 위에 있다. 크기와 줄 수가 적혀 있다.
    const pre = v.body.querySelector('pre');
    assert.equal(v.body.querySelectorAll('details').length, 0, '접어 두지 않는다');
    assert.equal(pre.textContent, h.rank.preview().text);
    assert.deepEqual(JSON.parse(pre.textContent), h.rank.payload());
    const all = []; const walk = (node) => { for (const c of node.childNodes) if (c.tagName) { all.push(c); walk(c); } }; walk(v.body);
    assert.ok(all.indexOf(pre) < all.indexOf(v.button('primary')));
    assert.match(v.text, new RegExp(`The complete message ${h.rank.preview().models} models`));
    assert.equal(pre.getAttribute('tabindex'), '0', '긴 내용은 탭으로 닿아 굴려 볼 수 있다');
    assert.deepEqual(v.keys(), ['primary']); assert.equal(v.button('primary').disabled, false);
    // 뼈대는 첫 번째 포커스 가능한 요소에 포커스를 둔다: 동의 단추가 아니다
    assert.equal(all.find((n) => n.getAttribute('tabindex') === '0' || n.tagName === 'BUTTON'), pre);
    assert.deepEqual([h.calls.length, h.browser.map.size], [0, 0]);
  } finally { v.restore(); }
});

test('panel: 동의 화면의 사실 — 운영자 · 저장하는 네 칸 · IP · 보관 기간 · 지우는 법 (PRIVACY.md 7판, 영어와 한국어)', async () => {
  const facts = {
    en: [/Lightsoft, contact@lightsoft\.dev/, /goes only to rank\.example\.test/, /30 days up to December 23, 2026/, /random ID that this browser makes/,
      /SHA-256 of the random ID/, /The model name/, /tokens of the 30 days/, /day of the last update/,
      /does not store your IP address/, /Cloudflare.*IP address, the time, the request path and browser details.*32 days/, /400 days/, /recovery history of the database for up to 30 days/,
      /loses the random ID.*cannot delete them by hand/, /gets more accurate as more people take part/, /model name of your own can reach the service/, /counts all others as “other”/, /No report sends figures by itself/],
    ko: [/Lightsoft, contact@lightsoft\.dev/, /rank\.example\.test 한 곳/, /2026년 12월 23일까지 30일/, /이 브라우저가 만드는 무작위 ID/,
      /무작위 ID를 SHA-256으로 바꾼 값/, /모델 이름/, /30일 동안의 토큰 수/, /마지막으로 보낸 날/,
      /IP 주소를 저장하지 않습니다/, /Cloudflare의 접속 기록에는 IP 주소, 시각, 요청 경로, 브라우저 정보.*32일/, /400일/, /복구 기록에 최대 30일/,
      /무작위 ID를 잃어버리면.*운영자에게 부탁해도 직접 지울 수 없습니다/, /참여자가 많아질수록 정확해집니다/, /직접 지은 모델 이름은 서비스에 도착할 수 있습니다/, /나머지는 모두 “other”로 셉니다/, /스스로 숫자를 보내는 일은 없습니다/],
  };
  for (const lang of ['en', 'ko']) {
    const h = open(), v = await mount(h, lang);
    try {
      for (const want of facts[lang]) assert.match(v.text, want, lang);
      // 사실이 아닌 말: ID 는 보낼 때 함께 나간다 / 첫 판의 약속들
      assert.equal(/stays in this browser|only in this browser|never leaves|once a day at most|two days later|이 브라우저에만|밖으로 나가지 않는 ID|이틀/i.test(v.text), false, lang);
    } finally { v.restore(); }
  }
});

test('panel: 동의 → 보내는 중 → 결과 → 철회, 화면마다 글자와 단추가 맞다', async () => {
  const h = open(), v = await mount(h);
  try {
    let release;
    h.queue.push((call) => new Promise((resolve) => { release = () => resolve(stored()(call)); }));
    v.body.scrollTop = 480; // 단추는 긴 안내문의 맨 아래에 있다
    await v.press('primary');
    assert.equal(v.screen, 'sending');
    assert.match(v.text, /Sending your figures/);
    assert.deepEqual([v.keys(), v.percents()], [[], []]);
    release(); await settle();

    assert.equal(v.screen, 'ready');
    assert.equal(v.body.scrollTop, 0, '새 화면은 맨 위부터 보인다');
    assert.equal(document.activeElement.className, 'rank__headline', '포커스는 결과의 제목으로');
    // 순위는 띠·근거와 함께, 정수 퍼센트, "추정"이라는 말, "공유한 사람들 가운데"
    assert.match(v.text, /Among people who chose to share their usage/);
    assert.match(v.text, /Top 51% Estimate You are in about the top 51% of participants, estimated: somewhere between 27% and 74%\./);
    assert.match(v.text, /An assumption from public leaderboards.*can be well off/);
    assert.equal(/developers|worldwide/i.test(v.text), false);
    assert.match(v.text, /Installs taking part At least 10/);
    assert.match(v.text, /Shared figures last computed \(UTC\) December 23, 2026/);
    assert.match(v.text, new RegExp(`Your 30-day usage ${h.app.fmt.compact(totalFor('medium'))} tokens Sent on December 23, 2026`));
    assert.match(v.text, /The stored figures are the ones of this report\./);
    // 모델: 참여자 옆에 내 것. 세계 랭킹에 도구 목록과 총합은 없다.
    assert.match(v.text, /claude-opus-5-5 You too 77%/); assert.match(v.text, /Other models 4\.6%/);
    assert.match(v.text, /You Your own split in the 30 days up to December 23, 2026/);
    assert.match(v.text, /Very heavy users count only in part, so this is not the total usage\./);
    assert.equal(/Public leaderboards|Claude Code|All participants together|[Aa]ctive days/.test(v.text), false);
    assert.match(v.text, /computed once a day\. Last time: December 23, 2026 \(UTC\)\./);
    assert.match(v.text, /listed only when at least 5 installs sent it/);
    assert.match(v.text, /enter the shared ones with the next daily computation/);
    assert.deepEqual(v.keys(), ['refresh', 'withdraw']);
    assert.ok(v.said.some((text) => /somewhere between 27% and 74%/.test(text)), '낭독기에 결과를 알린다');
    assert.equal(v.all.includes(h.record().installId), false, '화면에 진짜 ID 는 나오지 않는다');
    assert.equal(v.body.querySelector('pre').getAttribute('tabindex'), null, '접힌 JSON 상자는 탭 순서에 없다');

    // 철회: 한 번 더 묻고, 지운다
    v.button('withdraw').click();
    assert.equal(v.button('withdraw').hidden, true);
    assert.match(v.text, /Delete your data from the service and stop taking part\?/);
    assert.equal(h.calls.length, 1, '묻기만 했다');
    v.button('cancel').click();
    assert.equal(v.button('withdraw').hidden, false);
    v.button('withdraw').click();
    h.queue.push(answer(204));
    await v.press('confirm');
    assert.equal(v.screen, 'withdrawn');
    assert.match(v.text, /You are no longer taking part The service has confirmed that your rows are deleted\./);
    assert.match(v.text, /recovery history of the database after up to 30 days/);
    assert.deepEqual([v.percents(), h.browser.map.size], [[], 0]);
    await v.press('primary');
    assert.equal(v.screen, 'intro');
  } finally { v.restore(); }
});

test('panel: 다른 리포트를 연 참여자 — 보관된 숫자의 순위라고 밝히고, 따로 눌러야 바뀐다', async () => {
  const mine = open(); mine.queue.push(stored()); await mine.rank.consent();
  for (const [lang, banner, warning] of [
    ['en', /This place belongs to the figures this browser sent earlier \([\d.]+M tokens\), not to this report \([\d.]+B tokens in the 30 days up to December 23, 2026\)\./, /The stored figures are then replaced by the figures of this report\. Do this only if the report is your own\./],
    ['ko', /이 순위는 이 브라우저가 전에 보낸 숫자\([\d.]+억 토큰\)의 순위이며, 이 리포트\(2026년 12월 23일까지 30일 동안 [\d,.]+억 토큰\)의 순위가 아닙니다\./, /보관된 숫자가 이 리포트의 숫자로 바뀝니다\. 내 리포트일 때만 하세요\./],
  ]) {
    const h = open({ data: 'huge', browser: mine.browser });
    h.queue.push(answer(200, answerOf(totalFor('medium'))));
    const v = await mount(h, lang);
    try {
      assert.equal(methods(h), 'GET', '화면을 열면 묻기만 한다');
      assert.equal(v.screen, 'ready');
      assert.match(v.text, banner); assert.match(v.text, warning);
      assert.match(v.text, new RegExp(`${lang === 'en' ? 'Stored 30-day total' : '보관된 30일 합계'} ${h.app.fmt.compact(totalFor('medium')).replace('.', '\\.')}`));
      // 바꾸기 단추 위에 보낼 JSON 이 펼쳐져 있다
      const card = v.body.querySelector('.rank__card--update');
      assert.ok(card.querySelector('button[data-key="update"]'));
      assert.deepEqual(JSON.parse(card.querySelector('pre').textContent), h.rank.payload());
      assert.equal(card.querySelectorAll('details').length, 0);
      assert.deepEqual(v.keys(), ['update', 'refresh', 'withdraw']);
    } finally { v.restore(); }
  }
  const h = open({ data: 'huge', browser: mine.browser });
  h.queue.push(answer(200, answerOf(totalFor('medium'))), stored());
  const v = await mount(h);
  try {
    await v.press('update');
    assert.equal(methods(h), 'GET POST');
    assert.match(v.text, /The stored figures are the ones of this report\./);
    assert.deepEqual(v.keys(), ['refresh', 'withdraw']);
  } finally { v.restore(); }
  // 사용량이 없는 리포트: 바꾸기 단추가 없다
  const none = open({ data: { today: '2026-12-23', days: {} }, browser: mine.browser });
  none.queue.push(answer(200, answerOf(totalFor('huge'))));
  const n = await mount(none);
  try { assert.deepEqual(n.keys(), ['refresh', 'withdraw']); assert.match(n.text, /no usage in the 30 days up to December 23, 2026, so there is nothing to send/); } finally { n.restore(); }
});

test('panel: 참여자 순위가 아직 없으면 공개 리더보드를 그렇게 밝히고 보여 준다', async () => {
  const h = open(), v = await mount(h);
  try {
    h.queue.push(stored(FIRST));
    await v.press('primary');
    assert.equal(v.screen, 'ready');
    assert.match(v.text, /Installs taking part Fewer than 5/);
    assert.match(v.text, /Shared figures last computed \(UTC\) Not yet/);
    assert.match(v.text, /No shared statistics yet\. They appear after the next daily computation\./);
    assert.match(v.text, /Public leaderboards Too few installs have reported so far/);
    assert.match(v.text, /as of December 23, 2026\)\. These people are not participants of this ranking\./);
    assert.match(v.text, /Source: Tokscale, OpenRouter/);
    assert.equal(/Participants How the tokens/.test(v.text), false);
    assert.match(v.text, /Show \d+ more/);
  } finally { v.restore(); }
});

test('panel: 근거에 따라 말이 달라진다 — 섞음(추정) · 실측 · 범위의 끝', async () => {
  const show = async (percentile, participants = 10) => {
    const h = open(), v = await mount(h);
    h.queue.push(answer(200, answerOf(totalFor('medium'), { participants, you: { tokens: totalFor('medium'), percentile } })));
    await v.press('primary');
    const text = v.text; v.restore();
    return text;
  };
  const blend = await show({ top: 12, low: 6, high: 20, basis: 'blend', sample: 240 }, 260);
  assert.match(blend, /Top 12% Estimate You are in about the top 12% of participants, estimated: somewhere between 6% and 20%\./);
  assert.match(blend, /Estimate, partly from the data of at least 240 installs taking part\./);
  const measured = await show({ top: 3.4, low: 2.9, high: 4.1, basis: 'empirical', sample: 1200 }, 1300);
  assert.match(measured, /Top 3\.4% You are in the top 3\.4% of participants, most likely between 2\.9% and 4\.1%\./);
  assert.match(measured, /Among at least 1,200 installs taking part\./);
  assert.equal(/Estimate/.test(measured.slice(0, measured.indexOf('Installs taking part'))), false);
  // 범위의 끝: 1 % … 99 % 로 가두고, 맨 숫자만 내지 않는다. 서버가 정확히 100 을 주어도 "상위 100 %" 는 없다.
  const heavy = await show({ top: 0.01, low: 0.01, high: 0.4, basis: 'prior', sample: 0 });
  assert.match(heavy, /Top 1% Estimate Estimate: you used more tokens than almost all participants, which puts you within the top 1%\./);
  const light = await show({ top: 100, low: 100, high: 100, basis: 'prior', sample: 0 });
  assert.match(light, /Top 99% Estimate Estimate: almost all participants used more tokens than you, which puts you in the top 99% or lower\./);
  assert.equal(/100%|99\.9/.test(light.slice(0, light.indexOf('Installs taking part'))), false);
  const best = await show({ top: 0.4, low: 0.2, high: 0.7, basis: 'empirical', sample: 5000 }, 5200);
  assert.match(best, /Top 1% You used more tokens than almost all participants, which puts you within the top 1%\./);
  assert.equal(/Estimate|0\.\d%/.test(best.slice(0, best.indexOf('Installs taking part'))), false);
});

test('panel: 오류 화면 — 닿지 않음 · 요청 과다 · 자료 없음 · 다른 탭의 철회 · 철회 실패', async () => {
  const first = async (response) => { const h = open(), v = await mount(h); if (response) h.queue.push(response); await v.press('primary'); return { h, v }; };
  let x = await first(null);
  try {
    assert.equal(x.v.screen, 'error');
    assert.match(x.v.text, /That did not work The service could not be reached\./);
    assert.match(x.v.text, /may have arrived all the same/);
    assert.deepEqual([x.v.keys(), x.v.percents()], [['primary', 'withdraw'], []]);
    x.h.queue.push(stored()); await x.v.press('primary');
    assert.equal(x.v.screen, 'ready');
  } finally { x.v.restore(); }

  x = await first(failure(429, 'rate_limited', { 'Retry-After': '60' }));
  try { assert.match(x.v.text, /Too many requests came from your network in the last minute.*wait about 1 minute/); assert.deepEqual(x.v.keys(), ['primary', 'withdraw']); } finally { x.v.restore(); }

  // 서버에 자료가 없다: 처음 화면으로 돌아가되 그 까닭을 맨 위에 적는다. 보내지 않는다.
  const h = open(); h.queue.push(stored()); await h.rank.consent();
  const later = open({ browser: h.browser }); later.queue.push(failure(403, 'not_a_participant'));
  let v = await mount(later);
  try {
    assert.equal(v.screen, 'intro');
    assert.match(v.text, /holds no figures from this browser.*You are not taking part at the moment\./);
    assert.deepEqual([methods(later), v.percents()], ['GET', []]);
  } finally { v.restore(); }

  // 다른 탭에서 철회했다: 떠 있던 순위가 내려가고 까닭이 보인다
  const a = open(); a.queue.push(stored()); await a.rank.consent();
  const b = open({ browser: a.browser }); b.queue.push(answer(200, answerOf(totalFor('medium'))));
  v = await mount(b);
  try {
    assert.equal(v.screen, 'ready');
    a.queue.push(answer(204)); await a.rank.withdraw(); await settle();
    assert.equal(v.screen, 'intro');
    assert.match(v.text, /you withdrew in another tab/);
    assert.deepEqual([methods(b), v.percents()], ['GET', []]);
  } finally { v.restore(); }

  // 철회 실패: "아직 지워지지 않았다" 고 분명히 말하고, 다시 시도할 수 있다
  x = await first(stored());
  try {
    x.v.button('withdraw').click(); await x.v.press('confirm');
    assert.equal(x.v.screen, 'error');
    assert.match(x.v.text, /Your data is not deleted yet The service could not be reached, so your data may still be there\. The random ID is kept in this browser so that you can try again\./);
    assert.deepEqual([x.v.keys(), x.v.percents()], [['primary'], []]);
    assert.equal(/rows are deleted/.test(x.v.text), false);
    x.h.queue.push(answer(204)); await x.v.press('primary');
    assert.equal(x.v.screen, 'withdrawn');
    assert.equal(methods(x.h), 'POST DELETE DELETE');
  } finally { x.v.restore(); }

  // 묻기 실패: 보관한 순위를 보여 주고, 그렇다고 적는다
  const s = open(); s.queue.push(stored()); await s.rank.consent();
  v = await mount(open({ browser: s.browser }));
  try {
    assert.equal(v.screen, 'ready');
    assert.match(v.text, /The service could not be reached\. Check your connection and try again\./);
    assert.match(v.text, /These are the figures saved the last time this screen was open\./);
    assert.match(v.text, /Top 51%/);
  } finally { v.restore(); }
});

test('panel: #rank=mock 과 한국어 — 같은 규칙이 지켜진다', async () => {
  const h = open({ hash: '#lang=en&rank=mock' }), v = await mount(h, 'ko');
  try {
    assert.equal(v.screen, 'ready');
    assert.match(v.text, /미리보기입니다\. 아무것도 보내지 않으며/);
    assert.match(v.text, /사용량을 공유한 참여자 가운데/);
    assert.match(v.text, /상위 (\d+)% 추정 참여자 가운데 상위 약 \1%로 추정됩니다\. 실제로는 \d+%에서 \d+% 사이 어딘가일 수 있습니다\./);
    assert.match(v.text, /공개 리더보드 사용량을 공개한 사람들의 리더보드에서 토큰이 나뉘는 비율입니다\(2026년 12월 23일 기준\)/);
    // 서버가 있어야 참인 말은 하지 않는다
    assert.equal(/참여 중인 설치|마지막으로 계산|아직 없음|아직 참여자가 적어서|아직 공유 통계가 없습니다|보낸 내용 전부 보기|철회하고 내 데이터 지우기|보관된/.test(v.text), false);
    assert.equal(/[A-Za-z]{4,} [a-z]{3,} [a-z]{3,}/.test(v.text.replace(/claude|gpt|gemini|deepseek|opus|sonnet|haiku|preview|flash|astra|Tokscale|OpenRouter|other|JSON|UTC/g, '')), false, '영어 문장이 남아 있지 않다');
    assert.deepEqual(v.keys(), ['withdraw'], 'mock 에는 "다시 확인"도, 지움을 묻는 단계도 없다');
    // 나가기: 지울 것이 없으니 묻지 않고 동의 전 화면으로. 포커스는 첫머리(동의 단추가 아니다).
    await v.press('withdraw');
    assert.equal(v.screen, 'intro');
    assert.ok(v.said.some((text) => /보낸 것이 없으므로 지울 것도 없었습니다/.test(text)), '낭독기에 알린다');
    assert.equal(document.activeElement.className, 'rank__lead');
    assert.match(v.text, /이 숫자를 공유하고 순위 보기/);
    // 프로그램이 철회를 부르면(다른 모듈 · 도구) 철회 화면이 선다
    h.rank.consent(); await settle(); h.rank.withdraw(); await settle();
    assert.equal(v.screen, 'withdrawn');
    assert.match(v.text, /보낸 것이 없으므로 지울 것도 없었습니다/);
    await v.press('primary');
    assert.equal(document.activeElement.className, 'rank__lead', '철회 화면에서 돌아와도 포커스는 첫머리');
    await v.press('primary');
    assert.equal(v.screen, 'ready');
    assert.equal(h.calls.length, 0);
  } finally { v.restore(); }
});

test('panel: 순위 정보는 app.rank 에서만 읽고, 번역 키가 두 언어에 모두 있다 (소스)', () => {
  const panel = stripCode(source('src/ui/panels/rank.js'));
  assert.equal(/data\/prior|priorEstimate|priorPercentile/.test(panel), false, '패널은 사전 분포를 직접 읽지 않는다');
  assert.equal(/\bfetch\s*\(|localStorage|XMLHttpRequest/.test(panel), false);
  const en = JSON.parse(source('src/i18n/en/rank.json')), ko = JSON.parse(source('src/i18n/ko/rank.json'));
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  const used = [...source('src/ui/panels/rank.js').matchAll(/'(rank\.[\w.]+)'/g)].map((m) => m[1]).filter((k) => !k.endsWith('.'));
  const made = [
    ...['offline', 'server', 'rate', 'rejected', 'gone', 'left', 'storage'].map((k) => `rank.error.${k}`), ...['offline', 'server', 'rate', 'pending'].map((k) => `rank.error.withdraw.${k}`),
    ...['empty', 'storage', 'unsupported', 'rejected'].map((k) => `rank.block.${k}`), ...['consent', 'update', 'read', 'withdraw'].map((k) => `rank.sending.${k}`),
    ...['estimate', 'measured', 'low', 'high', 'lowMeasured', 'highMeasured'].map((k) => `rank.sentence.${k}`), ...['blend', 'empirical'].map((k) => `rank.note.${k}`), ...['prior', 'blend', 'empirical'].map((k) => `rank.basis.${k}`),
  ];
  for (const key of [...used, ...made]) assert.ok(key in en, key);
});

test('보낼 본문: Claude Code 통계로 채운 값은 30일 안에 들어도 보내지 않는다', () => {
  const row = (i) => [{ m: 'claude-opus-4-6', i, o: 0, w: 0, r: 0, c: 0 }];
  const payload = { year: '2026', today: '2027-01-15', days: { '2026-12-05': { 'claude-stats': row(900) }, '2026-12-10': { claude: row(7), 'claude-stats': row(100) } } };
  assert.deepEqual(P.buildSubmission(payload).models, [{ model: 'claude-opus-4-6', tokens: 7 }]);
});

test('보낼 것이 없는 까닭: 통계로 채운 값뿐인 30일은 "사용량 없음"과 다르게 말한다', () => {
  const row = [{ m: 'claude-opus-4-6', i: 9, o: 0, w: 0, r: 0, c: 0 }];
  const only = { year: '2026', today: '2027-02-05', days: { '2026-12-05': { 'claude-stats': row } } };
  assert.deepEqual([P.totalOf(P.buildSubmission(only)), P.onlyFilled(only)], [0, true]);
  assert.equal(P.onlyFilled({ year: '2026', today: '2027-02-05', days: { '2026-11-05': { 'claude-stats': row } } }), false);
  assert.equal(P.onlyFilled({ year: '2026', today: '2027-02-05', days: {} }), false);
});
