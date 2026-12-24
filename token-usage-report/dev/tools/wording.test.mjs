// 언어마다 다른 숫자 · 단위 · 날짜 표기, 줄바꿈, 글꼴 순서. 번역을 하면서 드러난 문제가 되살아나지 않게 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFormat } from '../src/format.js';
import { LANGS, makeT } from '../src/i18n.js';
import { keepTogether } from '../src/util/wordbreak.js';
import { fontStack } from '../src/fonts.js';
import { alignShift } from '../src/util/canvastext.js';
import { balanceText, breakAtoms } from '../src/story/captions.js';
import { breakPieces } from '../src/ui/share.draw.js';

const LY = 9.4607304725808e15;
const fmtOf = (code) => { const lang = LANGS.find((l) => l.code === code); return makeFormat(lang.intl, { t: makeT(lang) }); };
const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('복수형은 화면에 보이는 숫자를 따른다', () => {
  const f = fmtOf('en');
  assert.deepEqual([0, 1, 1.04, 1.3, 12.34, 99.96, 640, 999.6, 1234, 999_400, 999_600, 1_234_561, 26.2e9].map(f.count), [0, 1, 1, 1.3, 12.3, 100, 640, 1000, 1000, 1000, 1e6, 1e6, 1e6]);
  // 1,234,561 은 러시아어에서 단수이지만 화면에는 "1,2 млн" 이 보인다
  assert.equal(new Intl.PluralRules('ru').select(1_234_561), 'one');
  assert.notEqual(new Intl.PluralRules('ru').select(f.count(1_234_561)), 'one');
  for (const l of ['es', 'fr', 'pt-BR']) assert.equal(new Intl.PluralRules(l).select(f.count(26.2e9)), 'many', l);
});

test('백만 이상을 풀어 쓴 단위에는 전치사가 붙는다 (es · fr · pt)', () => {
  assert.equal(plain(fmtOf('es').distance(2.28e11, { long: true })), '228 millones de kilómetros');
  assert.equal(plain(fmtOf('fr').distance(2.28e11, { long: true })), '228 millions de kilomètres');
  assert.equal(plain(fmtOf('pt-BR').distance(2.28e11, { long: true })), '228 milhões de quilômetros');
  assert.equal(plain(fmtOf('fr').unit(13.8e9, 'year', { long: true })), '13,8 milliards d’années');
  assert.doesNotMatch(plain(fmtOf('es').unit(5, 'day', { long: true })), / de /);
  assert.doesNotMatch(plain(fmtOf('de').distance(2.28e11, { long: true })), / de /);
});

test('숫자와 한자 · 가나 단위 사이에는 빈칸이 없다', () => {
  assert.equal(fmtOf('ja').unit(9.5, 'year', { long: true }), '9.5年');
  assert.equal(fmtOf('ja').distance(2.5e6 * LY, { long: true }), '250万光年');
  assert.equal(fmtOf('zh-Hant').distance(2.28e11, { long: true }), '2.28億公里');
  assert.equal(fmtOf('zh-Hant').unit(9.5, 'year', { long: true }), '9.5年');
});

test('날짜와 줄임 숫자: 프랑스어 초하루, 헷갈리는 줄임말', () => {
  assert.equal(plain(fmtOf('fr').date('2026-12-01')), '1er décembre 2026');
  assert.equal(plain(fmtOf('fr').date('2026-12-11')), '11 décembre 2026');
  assert.equal(plain(fmtOf('id').compact(26.2e9)), '26,2 miliar');
  assert.equal(plain(fmtOf('vi').compact(26.2e9)), '26,2 tỷ');
});

test('줄인 숫자 뒤의 단위 꼴, 같은 글자로 줄어드는 말', () => {
  assert.equal(plain(makeFormat('ru', { distance: 'mi' }).distance(63.9e6 * 1609.344, { long: true })), '63,9 миллиона миль');
  assert.equal(plain(fmtOf('ru').duration(1.2e6 * 31557600)), '1,2 миллиона лет');
  assert.equal(plain(makeFormat('ru', { distance: 'mi' }).distance(5 * 1609.344, { long: true })), '5 миль');
  assert.equal(plain(makeFormat('pt-BR', { distance: 'mi' }).distance(63.9e6 * 1609.344)), '63,9 mi de milhas');
  assert.equal(plain(makeFormat('pt-BR', { distance: 'mi' }).distance(239000 * 1609.344)), '239.000 mi');
  assert.equal(plain(fmtOf('hi').compact(1.03e13)), '103 खरब'); // 짧은 꼴의 단위(नील)와 섞이지 않는다
});
test('일본어 · 중국어 줄바꿈: 구두점 뒤에서 쉬고, 날짜와 숫자는 단위와 붙어 있다', () => {
  assert.deepEqual(breakAtoms('41天，2026年3月6日至', 'zh-Hans').slice(0, 2), ['41天，', '2026年']);
  const ja = breakAtoms('1トークンは、印刷すると約1 cm。線はあなたの', 'ja');
  assert.equal(ja[0], '1トークンは、');
  assert.ok(ja.some((a) => /cm。$/.test(a)), JSON.stringify(ja));
});
test('큰 제목은 가운뎃점에서 나뉘고, 숫자와 그 이름은 붙어 있다', () => {
  const ctx = { font: '10px x', measureText: (s) => ({ width: [...s].length }) };
  assert.deepEqual(balanceText(ctx, 'At least 2.8B tokens · 17,200 mi', 24, 'en'), ['At least 2.8B tokens', '17,200 mi']);
  assert.deepEqual(balanceText(ctx, 'At least 2.8B tokens · 17,200 mi', 60, 'en'), ['At least 2.8B tokens · 17,200 mi']);
});
test('날짜 꼴: 초하루와 "г.", 그리고 설명 문장에서 마침표가 겹치지 않는 단위', () => {
  assert.match(fmtOf('fr').dateTime('2026-12-01T05:06:00Z'), /^1er décembre 2026/);
  assert.equal(fmtOf('ru').month('2026-12'), 'декабрь 2026\u00a0г.');
  assert.match(fmtOf('ru').date('2026-12-23'), /2026\u00a0г\.$/);
  for (const lang of ['es', 'pt-BR']) for (const m of [3e13, 4e15, 5e16, 2.5e22]) assert.doesNotMatch(fmtOf(lang).distance(m, { long: true }), /\.$/, `${lang} ${m}`);
  assert.equal(fmtOf('de').approx(999712), fmtOf('de').compact(1e6));
});
test('어림값은 줄임말이 없는 언어에서도 둥글게, 제목의 달 이름은 큰 글자로', () => {
  assert.equal(fmtOf('de').approx(428293), '428.000');
  assert.equal(fmtOf('ko').approx(4283, 2), '4,300');
  assert.equal(fmtOf('en').approx(428293), '428K');
  assert.equal(fmtOf('fr').monthTitle('2026-12'), 'Décembre 2026');
  assert.equal(fmtOf('ko').monthTitle('2026-12'), '2026년 12월');
  assert.equal(fmtOf('ja').dateMedium('2024-01-01'), '2024年1月1日');
});

test('일본어 · 중국어 줄바꿈: 낱말 가운데를 자르지 않는다', () => {
  // 분절기가 잘못 자른 조각을 차례로 넣어 본다 (브라우저마다 자르는 곳이 달라서, 규칙만 떼어 시험한다)
  const join = (pieces, locale) => { const out = []; let prev = ''; for (const p of pieces) { if (out.length && keepTogether(out.at(-1), prev, p, locale)) out[out.length - 1] += p; else out.push(p); prev = p; } return out; };
  assert.deepEqual(join(['トーク', 'ン', 'を', '一', '行', 'に'], 'ja'), ['トークンを', '一', '行に']);
  assert.deepEqual(join(['カ', 'リー', 'ニ', 'ン', 'グラード'], 'ja'), ['カリーニングラード']);
  assert.deepEqual(join(['使', 'っ', 'た'], 'ja'), ['使った']);
  assert.deepEqual(join(['韦', '布', '望远镜'], 'zh-Hans'), ['韦布', '望远镜']);
  assert.deepEqual(join(['1', '本', 'の', '線', 'に'], 'ja'), ['1本の', '線に']);
  assert.deepEqual(join(['27.7', '億', 'トークン'], 'ja'), ['27.7億', 'トークン']);
  assert.deepEqual(join(['word', 'word'], 'en'), ['word', 'word']);
  for (const cut of [(s, l) => breakAtoms(s, l), (s, l) => breakPieces(s, l)]) {
    assert.ok(cut('about 1 cm of text', 'en').some((a) => a.startsWith('1 cm')), '숫자와 단위는 붙어 다닌다');
    assert.ok(cut('примерно 17 200 км в строку', 'ru').some((a) => /200 км/.test(a)));
    assert.ok(cut('1 cat in 2 rooms', 'en').includes('1 '), '단위가 아닌 낱말은 붙이지 않는다');
  }
  for (const [text, locale] of [['使ったトークンを一行に印刷したら、どこまで届くでしょうか。', 'ja'], ['詹姆斯·韦布空间望远镜就在这里。', 'zh-Hans']]) {
    const atoms = breakAtoms(text, locale);
    assert.equal(atoms.join(''), text);
    // 가나만 남은 덩이는 문장부호 바로 뒤에서만 된다 (、|どこまで): 그 밖에는 앞말의 활용 어미나 조사다
    if (locale === 'ja') atoms.forEach((a, i) => { if (!/[、。，；！？]$/.test(atoms[i - 1] ?? '')) assert.doesNotMatch(a, /^[\u3041-\u309fー]+$/, `홀로 남은 가나: ${a}`); });
  }
});

test('글꼴: 그 언어의 글꼴이 다른 한자권 글꼴보다 먼저 온다', () => {
  const at = (lang, name) => fontStack(lang).indexOf(name);
  assert.ok(at('ja', 'Hiragino Sans') < at('ja', 'Apple SD Gothic Neo'));
  assert.ok(at('zh-Hans', 'PingFang SC') < at('zh-Hans', 'Apple SD Gothic Neo'));
  assert.ok(at('zh-Hant', 'PingFang TC') < at('zh-Hant', 'PingFang SC'));
  assert.ok(at('ko', 'Apple SD Gothic Neo') < at('ko', 'Hiragino Sans'));
  for (const { code } of LANGS) { const list = fontStack(code).split(', '); assert.equal(new Set(list).size, list.length, code); assert.equal(list.at(-1), 'sans-serif', code); }
});

test('캔버스 글자 맞춤을 직접 계산할 때: 시작 · 끝은 글의 방향을 따른다', () => {
  assert.deepEqual(['left', 'center', 'right', 'start', 'end'].map((a) => alignShift(a, 'ltr', 100)), [0, 50, 100, 0, 100]);
  assert.deepEqual(['left', 'center', 'right', 'start', 'end'].map((a) => alignShift(a, 'rtl', 100)), [0, 50, 100, 100, 0]);
});
