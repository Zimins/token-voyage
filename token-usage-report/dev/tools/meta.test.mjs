// 웹 페이지의 머리말(src/web/meta.js)의 단위 테스트: 서버가 묶어 쓰는 순수 함수다 (SHARE.md §4). 서버 쪽 확인은 token-usage-ranking/test/shares.test.ts 에 있다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findUsedKeys, generateI18n } from './i18n-gen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://voyage.test', ID = '0123456789abcdef';
const MODELS = [{ model: 'gpt-6', tokens: 600_000_000 }, { model: 'claude-opus-5-5', tokens: 2_100_000_000 }, { model: 'other', tokens: 68_123_456 }];
// 토큰 하나부터 서버가 받는 한도까지. 단계의 앞뒤와 복수형이 바뀌는 자리를 섞는다
const TOTALS = [1, 2, 21, 149, 150, 999, 1000, 9999, 10_000, 40_000, 123_456, 1_000_000, 2_000_000, 21_000_000, 1_274_200_000, 4_007_500_000, 38_440_000_000, 1e12, 1.5e13, 1e14, 1e15];

let meta, LANGS, TABLES, app, card;
before(async () => {
  generateI18n(root);
  meta = await import('../src/web/meta.js');
  ({ LANGS } = await import('../src/i18n.js'));
  ({ TABLES } = await import('../src/i18n/tables.gen.js'));
  app = await import('../src/app.js');
  card = await import('../src/ui/share.card.js');
});
const share = (over = {}) => meta.shareMeta({ name: null, models: MODELS, lang: 'ko', origin: ORIGIN, id: ID, ...over });

test('한 링크의 말: 한국어와 영어', () => {
  const ko = share({ name: '지민' });
  assert.equal(ko.ogTitle, '지민의 2026년 토큰 여행: 27.7억 토큰');
  assert.equal(ko.description, '토큰 하나를 1cm로 치면 27,700km, 지구 지름의 2.2배입니다. 책상에서 우주까지 직접 따라가 보세요.');
  assert.deepEqual([ko.lang, ko.dir, ko.locale, ko.siteName, ko.url, ko.makeUrl], ['ko', 'ltr', 'ko_KR', '토큰 보이저', `${ORIGIN}/s/${ID}?l=ko`, '/#install']);
  assert.deepEqual([ko.big, ko.distance, ko.total, ko.totalText], ['27.7억 토큰', '27,700km', '2,768,123,456', '2,768,123,456 토큰']);
  assert.deepEqual(ko.models, [{ name: 'claude-opus-5-5', share: '76%' }, { name: 'gpt-6', share: '22%' }, { name: '그 밖의 모델', share: '2.5%' }]);
  assert.deepEqual([ko.tokens, Math.round(ko.metres), ko.log.toFixed(4)], [2_768_123_456, 27_681_235, '7.4422']);
  const en = share({ lang: 'en' });
  assert.equal(en.ogTitle, 'A 2026 token voyage: 2.8 billion tokens');
  assert.equal(en.description, 'At 1 cm per token, that is 27,700 km. 2.2 times as long as the Earth is wide. Follow the line from the desk into space.');
  assert.equal(en.makeUrl, '/en#install');
  assert.equal(share({ lang: 'en', models: [{ model: 'gpt-6', tokens: 1 }] }).ogTitle, 'A 2026 token voyage: 1 token');
});

test('열네 언어 · 모든 크기: 빈칸이 남지 않고, 문장 부호가 겹치지 않고, 제목이 짧다', (t) => {
  const warned = t.mock.method(console, 'warn', () => {});
  for (const { code, dir } of LANGS) for (const tokens of TOTALS) for (const name of [null, 'Mina']) {
    const x = share({ name, lang: code, models: [{ model: 'gpt-6', tokens }] });
    const where = `${code} ${tokens}`;
    assert.deepEqual([x.lang, x.dir], [code, dir]);
    assert.match(x.locale, /^[a-z]{2}_[A-Z]{2}$/, where);
    for (const [key, text] of Object.entries(x)) if (typeof text === 'string') {
      assert.ok(text && !/[{}]|undefined|NaN|\.\.|。。|。\.|\s{2}|\s[.,。、]|^(web|share|story)\./.test(text), `${where} ${key}: ${text}`);
    }
    assert.ok([...x.ogTitle].length <= 90 && [...x.description].length <= 240, `${where}: ${x.ogTitle} / ${x.description}`);
    assert.equal(x.sentence === null, tokens < 150, where);
  }
  assert.deepEqual(warned.mock.calls.map((c) => c.arguments[0]), []);
});

test('앱이 같은 토큰에 보여 주는 숫자 · 거리 · 문장과 같다', () => {
  for (const { code, intl } of LANGS) for (const tokens of TOTALS) {
    const models = [{ model: 'gpt-6', tokens }];
    const x = share({ lang: code, models });
    const view = app.createApp({ payload: meta.sharedPayload({ name: null, url: x.url, models }), params: app.parseParams(`#lang=${code}`), env: { languages: [intl], region: 'KR' } });
    const c = card.buildCardModel(view);
    const plain = (text) => text.replace(/[\u2066-\u2069]/g, '');
    assert.deepEqual([x.total, x.distance, x.models[0].share], [c.total, c.distance, c.models.rows[0].share], `${code} ${tokens}`);
    if (x.sentence) assert.equal(x.sentence, plain(c.sentence), `${code} ${tokens}`);
  }
});

test('방향이 다른 이름만 격리한다', () => {
  assert.ok(share({ name: 'محمد', lang: 'ko' }).title.startsWith('\u2068محمد\u2069'));
  assert.ok(share({ name: 'Mina', lang: 'ar' }).title.includes('\u2068Mina\u2069'));
  for (const [name, lang] of [['محمد', 'ar'], ['Mina', 'ko']]) assert.doesNotMatch(share({ name, lang }).title, /[\u2066-\u2069]/);
});

test('언어 고르기: ?l= → Accept-Language 의 q 순서 → 영어', () => {
  const cases = [
    ['ko', 'en', 'ko'], ['zh-Hant', null, 'zh-Hant'], ['pt-BR', null, 'pt-BR'], ['KO', null, 'en'], ['__proto__', null, 'en'], ['', 'ja', 'ja'],
    [null, 'fr-CH, fr;q=0.9, en;q=0.8, de;q=0.7, *;q=0.5', 'fr'], [null, 'en;q=0.1, zh-HK;q=0.7', 'zh-Hant'], [null, 'zh', 'zh-Hans'], [null, 'sv, ko;q=0, pt;q=0.3', 'pt-BR'],
    [null, 'sv', 'en'], [null, null, 'en'], [null, ',;q=,;;', 'en'],
  ];
  for (const [l, header, code] of cases) assert.equal(meta.pickMetaLang(l, header), code, `${l} ${header}`);
});

test('신호 페이지와 없어진 링크: 모든 언어에 말이 있다', () => {
  for (const { code } of LANGS) {
    const signals = meta.signalsMeta({ lang: code, origin: ORIGIN }), gone = meta.goneMeta({ lang: code, origin: ORIGIN });
    assert.equal(signals.url, `${ORIGIN}/signals?l=${code}`);
    for (const text of [signals.title, signals.ogTitle, signals.description, signals.imageAlt, signals.makeText, gone.title, gone.text, gone.makeText, gone.signalsText]) assert.ok(text && !/[{}]|^(web|signals)\./.test(text), code);
  }
});

test('화면에 넘길 자료: 약속한 모양이고, 앱은 날짜를 모르는 자료로 본다', () => {
  assert.deepEqual(meta.sharedPayload({ name: undefined, url: 'u', models: [{ model: 'gpt-6', tokens: 5 }] }), {
    year: '2026', web: { kind: 'shared', name: null, url: 'u' }, generatedAt: null, today: null,
    days: { '2026-01-01': { shared: [{ m: 'gpt-6', i: 0, o: 0, w: 0, r: 0, x: 5, c: 0 }] } }, ranking: { url: '' },
  });
  assert.deepEqual(meta.signalsPayload(), { year: '2026', web: { kind: 'signals' }, generatedAt: null, today: null, days: {}, ranking: { url: '' } });
  const view = app.createApp({ payload: meta.sharedPayload({ name: null, url: 'u', models: MODELS }), env: { languages: ['en'] } });
  assert.deepEqual([view.web.kind, view.model.undated, view.model.totals.total], ['shared', true, 2_768_123_456]);
});

// 서버는 META_KEYS 에 드는 문장만 묶는다: 여기에 없는 문장을 쓰면 서버에서는 열쇠 이름이 그대로 나온다.
test('META_KEYS: 이 파일이 쓰는 문장을 모두 담는다', () => {
  const files = ['src/web/meta.js', 'src/share/words.js'].map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const used = findUsedKeys(files).map((x) => x.key);
  assert.ok(used.length > 10);
  assert.deepEqual(used.filter((key) => !meta.META_KEYS.test(key)), []);
  for (const prefix of ['share.far.', 'format.big.', 'format.ly']) assert.ok(Object.keys(TABLES.en).filter((key) => key.startsWith(prefix)).every((key) => meta.META_KEYS.test(key)), prefix);
});
