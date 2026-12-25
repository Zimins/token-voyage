// 통계로 채운 값(payload.claudeStats)이나 지워졌을 수 있는 기록이 있을 때 화면의 말이 달라지는지 본다. 브라우저 없이 돈다.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';
import { buildModel } from '../src/model.js';
import { dateAbout, historyIncomplete, stampText } from '../src/passport/stamps.text.js';
import { badgeText } from '../src/passport/badges.text.js';
import { evaluateBadges } from '../src/passport/badges.js';
import { sharedReport } from './web.fixture.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
let APP, DIRECTOR;
before(async () => {
  generateI18n(root);
  APP = await import('../src/app.js'); DIRECTOR = await import('../src/story/director.js');
});
function make(payload, lang = 'en') {
  const app = APP.createApp({ payload, params: APP.parseParams(`#lang=${lang}&rm=0`), env: { languages: [lang], timeZone: 'Europe/Berlin', region: 'DE' } });
  const seen = [], { warn, error } = console;
  console.warn = console.error = (...a) => seen.push(a.join(' '));
  try { app.director = DIRECTOR.createDirector(app); } finally { console.warn = warn; console.error = error; }
  assert.deepEqual(seen, [], '빠진 키 · 채우지 않은 칸이 없다');
  return app;
}
// 가운데 날부터 통계로 채운 것처럼 만든다
function filled(name = 'medium') {
  const payload = load(name), dates = Object.keys(payload.days).sort();
  payload.claudeStats = { from: dates[Math.floor(dates.length / 2)], to: dates.at(-3), tokens: 1000 };
  return payload;
}
const sceneTexts = (app) => app.director.timeline.slides.flatMap((s) => (s.lines ?? []).map((l) => l.text));

test('모델: 통계로 채웠으면 "약"이고 "이상"이 아니다. 보는 기간이 채운 날과 겹치지 않으면 그대로다', () => {
  const payload = filled(), model = buildModel(payload);
  assert.deepEqual([model.approximate, model.lowerBound, model.claudeStats], [true, false, payload.claudeStats]);
  const before = buildModel(payload, { to: Object.keys(payload.days).sort()[0] });
  assert.deepEqual([before.approximate, before.claudeStats], [false, null]);
});

test('날짜: 채운 날부터는 "쯤", 그 앞은 그대로다', () => {
  const app = make(filled(), 'ko'), { from } = app.model.claudeStats;
  assert.equal(dateAbout(app.model, from), true);
  assert.equal(dateAbout(app.model, '2026-01-01'), false);
  assert.equal(dateAbout(app.model, null), false);
  assert.equal(dateAbout(buildModel(load('medium')), from), false);
  const stamp = { state: 'reached', date: from, stage: { id: 'x', m: 10 } };
  assert.match(stampText(app, stamp, { approx: true, about: true }).sr, /쯤 도달/);
  const badge = evaluateBadges(app.model, app.journey).find((b) => b.earned && b.date && b.id !== 'first');
  assert.match(badgeText(app, badge, { about: true }).date, /쯤 획득/);
});

test('Gemini CLI: 오래된 대화를 지웠을 수 있으면 날짜를 "늦어도"로 말한다', () => {
  const model = { firstDate: '2026-02-01', claudeCompleteFrom: null, geminiCompleteFrom: '2026-05-01', agents: [{ id: 'gemini' }] };
  assert.equal(historyIncomplete(model), true);
  assert.equal(historyIncomplete({ ...model, agents: [{ id: 'codex' }] }), false);
  assert.equal(historyIncomplete({ ...model, geminiCompleteFrom: null }), false);
});

test('여정: 내 리포트는 채웠을 때만, 공유받은 링크는 늘 부정확할 수 있다고 적는다', () => {
  const mine = make(filled(), 'ko');
  assert.ok(sceneTexts(mine).some((s) => s.includes('Claude Code 통계')), '채운 값이 있으면 합계 장면에 적는다');
  assert.equal(sceneTexts(make(load('medium'), 'ko')).some((s) => s.includes('부정확할 수')), false);
  const shared = make(sharedReport(), 'ko');
  assert.ok(sceneTexts(shared).some((s) => s === shared.t('story.note.shared')), '공유받은 링크');
});

test('공유 창: 통계로 채운 값이 있으면 올리기 전에 부정확할 수 있다고 알린다', async () => {
  const { installFakeDom } = await import('./rank.dom.mjs');
  const { createLinkPart } = await import('../src/ui/share.link.js');
  const restore = installFakeDom();
  try {
    const open = (payload, made = false) => {
      const app = make(payload, 'ko');
      const client = { made, link: made ? { name: null, id: 'AbCdEfGhIjKlMnOp', listed: false, tokens: 5 } : null, current: false, url: () => 'https://example.com/s/AbCdEfGhIjKlMnOp', busy: null, removed: false, error: null, total: app.modelAll.totals.total, models: [{ model: 'claude-opus-4-6', tokens: 5 }], sync() {}, clear() {} };
      const part = createLinkPart(app, client), node = document.createElement('div');
      node.replaceChildren = (...kids) => { node.textContent = ''; node.append(...kids); }; // 가짜 DOM 에 없는 것
      node.contains = () => false;
      part.open(node); part.close();
      return [node.textContent, app.t('share.link.inaccurate')];
    };
    const [yes, note] = open(filled());
    assert.ok(yes.includes(note));
    assert.equal(open(load('medium'))[0].includes(note), false);
    assert.ok(open(filled(), true)[0].includes(note), '만든 링크를 바꾸기 전에도 알린다');
    assert.equal(open(load('medium'), true)[0].includes(note), false);
  } finally { restore(); }
});

test('공유 페이지: 3D 가 없는 글 화면과 이메일에도 부정확할 수 있다고 적는다', async () => {
  const { shareMeta } = await import('../src/web/meta.js');
  const meta = shareMeta({ name: null, models: [{ model: 'claude-opus-5-5', tokens: 5e9 }], lang: 'ko', origin: 'https://example.com', id: 'AbCdEfGhIjKlMnOp' });
  assert.equal(meta.noteText, '각자 컴퓨터의 기록으로 센 수치라 부정확할 수 있습니다.');
});
