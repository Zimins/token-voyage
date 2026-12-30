// 스토리 모듈의 단위 테스트: 타임라인(픽스처마다), state(time) 의 순수성, 이벤트(stamp · tag · ring), 줄바꿈, 오도미터, 자막 배치.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';
import { countAt, digitCells, digitGlyphs, rollAt, wheelDigit, LOCK_FIRST } from '../src/story/countup.js';
import { VIEW_MAX, VIEW_MIN } from '../src/journey.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = ['tiny', 'small', 'medium', 'huge'];
const ORDER = ['intro', 'total', 'zoom', 'here', 'books', 'model', 'agents', 'records', 'rank', 'beyond', 'summary'];
const load = (name) => JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8'));
let appModule, directorModule, timelineModule, captionsModule;
before(async () => {
  generateI18n(root);
  appModule = await import('../src/app.js'); directorModule = await import('../src/story/director.js');
  timelineModule = await import('../src/story/timeline.js'); captionsModule = await import('../src/story/captions.js');
});

// console.error / console.warn 을 잠깐 가로챈다: 없는 번역 키·채우지 않은 {칸}은 경고로 드러난다.
function capture(fn) {
  const seen = [], error = console.error, warn = console.warn;
  console.error = (...a) => seen.push(a.map(String).join(' ')); console.warn = (...a) => seen.push(a.map(String).join(' '));
  try { fn(); } finally { console.error = error; console.warn = warn; }
  return seen;
}
function make(fixture, lang = 'en', extra = '', payload = null) {
  const { createApp, parseParams } = appModule;
  const app = createApp({ payload: payload ?? load(fixture), params: parseParams(`#lang=${lang}&rm=0${extra}`), env: { languages: [lang], timeZone: 'Asia/Seoul' } });
  let director = null;
  const warned = capture(() => { director = directorModule.createDirector(app); });
  app.director = director;
  return { app, director, slides: director.timeline.slides, warned };
}
const MOCK_STATS = { top: 0.18, lo: 0.068, hi: 0.35, basis: 'prior', participants: 1200, models: [{ model: 'model-a', share: 0.6 }, { model: 'model-b', share: 0.4 }], agents: [], asOf: '2026-12-01' };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
// 상태에서 보이는 것만 글로 옮긴다(재사용하는 보관소 eventPool · override 의 남은 값은 뺀다)
const snap = (st) => JSON.stringify({ time: st.time, index: st.index, id: st.id, local: st.local, progress: st.progress, duration: st.duration, log: st.camera.log,
  pose: st.camera.poseOverride && { ...st.camera.poseOverride }, lines: st.lines, reachTokens: st.reachTokens, events: st.events });

// ── 타임라인 ──────────────────────────────────────────────────────────────────────────────────────
for (const fixture of FIXTURES) {
  for (const lang of ['en', 'ko']) {
    test(`타임라인 ${fixture} · ${lang}: 슬라이드 구성, 시작 시각, 길이`, () => {
      const { app, director, slides, warned } = make(fixture, lang);
      assert.deepEqual(warned, [], '타임라인을 만드는 동안 경고가 없어야 한다(없는 키 · 빈 칸)');
      const ids = slides.map((s) => s.id);
      assert.deepEqual(ids.slice(0, 3), ['intro', 'total', 'zoom']);
      assert.equal(ids.at(-1), 'summary');
      assert.deepEqual(ids, ORDER.filter((id) => ids.includes(id)), '정해진 순서를 지킨다');
      assert.equal(new Set(ids).size, ids.length);
      // 데이터가 없으면 슬라이드도 없다
      assert.equal(ids.includes('agents'), app.model.agents.length >= 2, '에이전트가 둘 이상일 때만 agents');
      assert.equal(ids.includes('model'), app.model.models.length > 0);
      assert.equal(ids.includes('records'), Boolean(app.model.records?.busiestDay));
      assert.equal(ids.includes('here'), Boolean(app.journey.current || app.journey.next));
      assert.equal(ids.includes('rank'), false, '랭킹 통계가 없으면 rank 슬라이드도 없다');
      // 시작 시각은 앞 슬라이드의 끝이고, 전체 길이는 1분 안쪽 (문장마다 읽을 시간을 주므로 45초를 넘는다)
      let at = 0;
      for (const s of slides) {
        assert.ok(near(s.start, at), `${s.id}.start`);
        assert.ok(s.duration >= 3 && s.duration <= 10.5, `${s.id}.duration ${s.duration}`);
        assert.ok(s.settle > 0 && s.settle < s.duration, `${s.id}.settle`);
        at += s.duration;
      }
      assert.ok(near(director.duration, at));
      assert.ok(at >= 44 && at <= 60, `전체 ${at.toFixed(1)}초`);
      const plain = slides.filter((s) => s.id !== 'zoom' && s.id !== 'beyond');
      for (const s of plain) assert.ok(s.duration <= 6.5, `${s.id} 는 6.5초까지 (${s.duration.toFixed(1)})`);
    });

    test(`타임라인 ${fixture} · ${lang}: 줄은 숫자 하나, 두 가지 어조`, () => {
      const { app, slides } = make(fixture, lang);
      for (const s of slides) {
        assert.ok(s.lines.length >= 2 && s.lines.length <= 4, `${s.id}: 줄 ${s.lines.length}개`);
        assert.equal(s.lines.filter((l) => l.style === 'hero').length, 1, `${s.id}: hero 줄은 하나`);
        assert.ok(s.lines.some((l) => l.style === 'context' || l.style === 'gold'), `${s.id}: 회색(또는 금색) 맥락 줄`);
        let last = 0;
        for (const l of s.lines) {
          assert.equal(typeof l.text, 'string');
          assert.ok(l.text.trim().length > 0, `${s.id}: 빈 줄`);
          assert.doesNotMatch(l.text, /[{}]|undefined|NaN|null|\[object/, `${s.id}: ${l.text}`);
          assert.ok(l.at >= 0 && l.at < s.duration - 1, `${s.id}: 줄이 읽을 틈 없이 늦게 나온다`);
          last = Math.max(last, l.at + (l.count?.duration ?? 0));
        }
        assert.ok(s.settle >= last + 0.2, `${s.id}: settle(${s.settle}) 에는 모든 줄이 나와 있다`);
        assert.equal(typeof s.aria, 'string'); assert.ok(s.aria.length > 0);
        for (const l of s.lines) if (l.style === 'hero' || l.style === 'context') assert.ok(s.aria.includes(l.text), `${s.id}: 낭독에 문장이 들어 있다`);
        for (const e of s.events) {
          assert.ok(['stamp', 'tag', 'ring'].includes(e.type), `${s.id}: 이벤트 종류 ${e.type}`);
          assert.equal(typeof e.id, 'string');
          assert.ok(e.at >= 0 && e.duration > 0 && e.at + e.duration <= s.duration + 1e-9, `${s.id}: ${e.type}:${e.id} 는 슬라이드 안에서 켜진다`);
        }
      }
      // 숫자 줄(오도미터)은 total 하나이고 값은 전체 토큰 수다
      const counts = slides.flatMap((s) => s.lines.filter((l) => l.count).map((l) => [s.id, l]));
      assert.equal(counts.length, 1); assert.equal(counts[0][0], 'total');
      assert.equal(counts[0][1].count.value, app.model.totals.total);
      assert.equal(counts[0][1].text, app.fmt.full(app.model.totals.total));
    });
  }
}

test('타임라인: 랭킹 통계가 생기면 rank 슬라이드가 beyond 앞에 들어온다', () => {
  const { app, director } = make('medium');
  const before = director.duration, ids = director.timeline.slides.map((s) => s.id);
  app.rank = { stats: MOCK_STATS };
  const warned = capture(() => director.rebuild());
  assert.deepEqual(warned, []);
  const after = director.timeline.slides.map((s) => s.id), rank = director.timeline.slides.find((s) => s.id === 'rank');
  assert.ok(rank, 'rank 슬라이드');
  assert.deepEqual(after.filter((id) => id !== 'rank'), ids);
  assert.equal(after[after.indexOf('rank') + 1], 'beyond');
  assert.ok(director.duration > before + 3 && director.duration <= before + 6, 'rank 는 3~6초를 더한다');
  assert.ok(rank.lines.find((l) => l.style === 'hero').text.includes(app.fmt.percent(0.18, 0)), '순위는 app.fmt 로 쓴다');
  // 아주 높은 순위도 0% 로 뭉개지지 않는다
  app.rank = { stats: { ...MOCK_STATS, top: 0.00012, lo: 0.00002, hi: 0.00058 } };
  director.rebuild();
  const hero = director.timeline.slides.find((s) => s.id === 'rank').lines.find((l) => l.style === 'hero').text;
  assert.ok(!hero.includes(app.fmt.percent(0, 0)), hero);
  assert.ok(hero.includes(app.fmt.percent(0.01, 0)), '랭킹 화면과 같은 숫자: 표시는 1% 에서 멈춘다');
  app.rank = null; director.rebuild();
  assert.deepEqual(director.timeline.slides.map((s) => s.id), ids);
});

test('타임라인: 기록이 하나도 없어도 이야기는 선다 (슬라이드 하나, 경고 없음)', () => {
  for (const lang of ['en', 'ko']) {
    const { director, slides, warned } = make('tiny', lang, '', { ...load('tiny'), days: {} });
    assert.deepEqual(warned, []);
    assert.ok(slides.length >= 1); assert.equal(slides[0].id, 'intro');
    assert.ok(slides.every((s) => s.lines.length > 0 && s.duration > 0));
    assert.doesNotThrow(() => { for (let t = 0; t <= director.duration; t += 0.25) director.state(t, director.createState()); });
  }
});

test('타임라인: 토큰 하나뿐인 기록도 문장이 어긋나지 않는다 (영어의 단수)', () => {
  const days = (n) => ({ '2026-12-22': { claude: [{ m: 'claude-sonnet-5-5', i: n, o: 0, w: 0, r: 0, c: 0 }] } });
  for (const [n, lang] of [[1, 'en'], [1, 'ko'], [5, 'en'], [120, 'en']]) {
    const { app, director, slides, warned } = make('tiny', lang, '', { ...load('tiny'), days: days(n) });
    assert.deepEqual(warned, []);
    assert.equal(app.model.totals.total, n);
    assert.deepEqual(slides.map((s) => s.id).slice(0, 3), ['intro', 'total', 'zoom']); assert.equal(slides.at(-1).id, 'summary');
    const texts = slides.flatMap((s) => [...s.lines.map((l) => l.text), ...s.events.map((e) => e.data.text ?? e.data.value ?? ''), s.aria]);
    for (const text of texts) {
      assert.doesNotMatch(text, /[{}]|undefined|NaN|Infinity/, text);
      if (lang === 'en' && n === 1) assert.doesNotMatch(text, /\b1 (more )?tokens\b|\b1 (days|words|pages|novels)\b/, text);
    }
    if (lang === 'en') assert.ok(slides.find((s) => s.id === 'zoom').lines.at(-1).text.startsWith(n === 1 ? '1 token ' : `${n} tokens `));
    assert.doesNotThrow(() => { for (let t = 0; t <= director.duration; t += 0.1) director.state(t, director.createState()); });
    const reach = director.state(slides[1].start + slides[1].duration - 0.01, director.createState()).reachTokens;
    assert.equal(reach, n);
    // 줄이 아주 짧아도 카메라는 설 수 있는 범위 안에 있고, 마지막에는 다른 기록과 같은 지평선에 선다
    for (const slide of slides) if (slide.camera) for (const v of [slide.camera.fromLog, slide.camera.toLog]) assert.ok(v >= VIEW_MIN && v <= VIEW_MAX, `${slide.id}: 카메라 ${v}`);
    const far = make('tiny', lang).slides.find((s) => s.id === 'beyond').camera.toLog;
    assert.ok(Math.abs(slides.find((s) => s.id === 'beyond').camera.toLog - far) < 1e-9, 'beyond 가 같은 지평선에서 끝난다');
  }
});

test('타임라인: 지도 끝을 지난 줄에서도 이야기가 선다 (beyond 는 빠진다)', () => {
  const days = (n) => ({ '2026-12-21': { claude: [{ m: 'model-a', i: n, o: 0, w: 0, r: 0, c: 1 }] }, '2026-12-22': { codex: [{ m: 'model-b', i: n / 3, o: 0, w: 0, r: 0, c: 1 }] } });
  for (const lang of ['en', 'ko']) {
    const base = make('tiny', lang);
    const last = base.app.journey.stages.at(-1);
    const past = make('tiny', lang, '', { ...load('tiny'), days: days(last.tokens * 10) });
    assert.deepEqual(past.warned, []);
    assert.ok(past.app.journey.stages.every((s) => s.reached), '모든 단계를 지났다');
    const ids = past.slides.map((s) => s.id);
    assert.ok(!ids.includes('beyond')); assert.equal(ids.at(-1), 'summary'); assert.ok(ids.includes('zoom') && ids.includes('here'));
    for (const slide of past.slides) {
      assert.equal(slide.lines.filter((l) => l.style === 'hero').length, 1, `${slide.id}: hero 한 줄`);
      for (const l of slide.lines) assert.doesNotMatch(l.text, /[{}]|undefined|NaN|Infinity/, l.text);
      if (slide.camera) for (const v of [slide.camera.fromLog, slide.camera.toLog]) assert.ok(v >= VIEW_MIN && v <= VIEW_MAX);
    }
    assert.doesNotThrow(() => { for (let t = 0; t <= past.director.duration; t += 0.1) past.director.state(t, past.director.createState()); });
    // 은하만 남은 줄: 지평선은 아직 닿지 못한 가장 먼 단계
    const near = make('tiny', lang, '', { ...load('tiny'), days: days(last.tokens / 100) });
    assert.deepEqual(near.warned, []);
    assert.ok(near.slides.some((s) => s.id === 'beyond'));
  }
});

test('타임라인: 움직임 줄이기에서도 같은 슬라이드, 같은 길이', () => {
  for (const fixture of ['tiny', 'huge']) {
    const a = make(fixture, 'en'), b = make(fixture, 'en', '&rm=1');
    assert.equal(b.app.reducedMotion, true);
    assert.deepEqual(b.slides.map((s) => [s.id, s.duration]), a.slides.map((s) => [s.id, s.duration]));
    // 줄은 처음부터 다 자라 있고, 카메라는 처음부터 도착해 있다
    const total = b.slides.find((s) => s.id === 'total'), zoom = b.slides.find((s) => s.id === 'zoom');
    assert.equal(b.director.state(total.start + 0.05, b.director.createState()).reachTokens, b.app.model.totals.total);
    assert.ok(near(b.director.state(zoom.start + 0.05, b.director.createState()).camera.log, zoom.camera.toLog, 1e-9));
  }
});

test('타임라인: 단계·고리·수치는 app.journey 에서 읽는다 (소스에 id 나 상수를 적지 않는다)', async () => {
  const src = readFileSync(join(root, 'src/story/timeline.js'), 'utf8') + readFileSync(join(root, 'src/story/captions.js'), 'utf8');
  const { LADDER } = await import('../src/data/ladder.js'), { STORIES } = await import('../src/data/stories.js');
  const ids = [...LADDER, ...STORIES].map((x) => x.id).filter((id) => typeof id === 'string' && id.length > 3);
  assert.ok(ids.length > 20);
  for (const id of ids) assert.ok(!new RegExp(`['"\`]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`).test(src), `단계·고리 id '${id}' 를 소스에 적지 않는다`);
  assert.doesNotMatch(src, /from '\.\.\/data\//, 'src/data 를 직접 읽지 않는다');
});

// ── 이벤트 ────────────────────────────────────────────────────────────────────────────────────────
for (const fixture of FIXTURES) {
  test(`zoom ${fixture}: 한 번의 끊기지 않는 물러남, 스탬프는 지나온 단계에서 차례로 켜진다`, () => {
    const { app, director, slides } = make(fixture);
    const { journey } = app, zoom = slides.find((s) => s.id === 'zoom'), total = slides.find((s) => s.id === 'total');
    assert.ok(near(zoom.camera.fromLog, total.camera.toLog, 1e-9), '앞 슬라이드가 끝난 자리에서 출발한다');
    assert.ok(near(zoom.camera.toLog, journey.viewLog, 1e-9), '내 줄의 끝이 보이는 자리에서 멈춘다');
    // 카메라는 한 방향으로만 움직이고 중간에 서지 않는다
    let prev = -Infinity;
    for (let local = 0; local <= zoom.duration; local += 0.1) {
      const log = director.state(zoom.start + local, director.createState()).camera.log;
      assert.ok(log >= prev - 1e-9, `log 가 되돌아간다 (${local.toFixed(1)}초)`);
      prev = log;
    }
    assert.equal(director.state(zoom.start - 0.01, director.createState()).camera.poseOverride, null, 'zoom 직전에는 카메라 덮어쓰기가 없다');
    assert.equal(director.state(zoom.start + 1, director.createState()).reachTokens, null, 'zoom 은 다 자란 줄을 따라 물러난다');
    const stamps = zoom.events.filter((e) => e.type === 'stamp');
    if (!journey.current) { assert.equal(stamps.length, 0); return; }
    assert.equal(zoom.exhibit?.type, 'stamps');
    // 첫 스탬프 = 지금 단계. 다른 이벤트와 겹치지 않는다(계약: 켜진 동안 그 이벤트 하나만).
    const first = zoom.events.find((e) => e.type === 'stamp');
    assert.equal(first.id, journey.current.id);
    for (const e of zoom.events) if (e !== first) assert.ok(e.at + e.duration <= first.at - 0.01 || e.at >= first.at + first.duration, `${e.id} 가 지금 단계의 스탬프와 겹친다`);
    assert.equal(director.state(zoom.start + first.at + 0.6, director.createState()).events.length, 1);
    assert.equal(director.state(zoom.start + 1, director.createState()).events.length, 0, '첫 1.2초에는 아무것도 켜지지 않는다');
    let gap = Infinity;
    const sorted = [...stamps].sort((a, b) => a.at - b.at);
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i], stage = journey.stage(e.id);
      assert.ok(stage, `스탬프 ${e.id} 는 사다리의 단계다`);
      assert.equal(stage.reached, true, '닿은 단계만 찍는다');
      assert.equal(e.data.name, app.t(stage.labelKey));
      if (stage.date) assert.equal(e.data.date, app.model.months.some((m) => m.incomplete) ? app.t('passport.reachedBy', { date: app.fmt.date(stage.date) }) : app.fmt.date(stage.date), '기록이 지워졌을 수 있으면 "늦어도" (여권과 같은 말)');
      assert.ok(e.at >= 1.2 - 1e-9, '문장이 먼저 나온 뒤에 찍는다');
      if (i > 0) { gap = Math.min(gap, e.at - sorted[i - 1].at); assert.ok(stage.m >= journey.stage(sorted[i - 1].id).m, '가까운 단계부터 먼 단계로'); }
      // 카메라가 그 단계를 지난 뒤에 찍힌다
      assert.ok(director.state(zoom.start + e.at + 0.02, director.createState()).camera.log >= stage.log - 0.3, `${e.id}: 카메라가 아직 그 단계에 못 미쳤다`);
    }
    assert.equal(sorted.at(-1).id, journey.current.id, '마지막에 찍히는 것이 지금 단계');
    if (sorted.length > 1) assert.ok(gap >= 0.8, `스탬프 사이가 너무 가깝다 (${gap.toFixed(2)}초)`);
  });

  test(`beyond ${fixture}: 고리는 app.journey.rings 의 순서대로, 내 줄은 제자리에, 끝에는 어느 줄도 닿지 못한 지평선`, () => {
    const { app, director, slides } = make(fixture);
    const { journey } = app, beyond = slides.find((s) => s.id === 'beyond');
    assert.equal(beyond.exhibit?.type, 'rings');
    const rings = beyond.events.filter((e) => e.type === 'ring');
    assert.ok(rings.length <= 4, '목록은 네 줄까지: 한 장면에서 읽을 수 있는 만큼만');
    assert.equal(rings.filter((e) => e.id === 'you').length, 1, "'you' 는 한 번");
    const you = rings.findIndex((e) => e.id === 'you');
    const known = new Map(journey.rings.map((r) => [r.id, r]));
    let prevTokens = 0, prevAt = 0;
    rings.forEach((e, i) => {
      assert.equal(typeof e.data.name, 'string'); assert.equal(typeof e.data.value, 'string');
      assert.match(e.data.amount, /\d/, `${e.id}: 얼마나 썼는지 토큰 수를 적는다`);
      assert.ok(['violet', 'gold', 'line'].includes(e.data.tone));
      assert.equal(e.data.lit, e.id === 'you', '처음부터 켜져 있는 것은 내 줄뿐');
      if (e.id === 'you') { assert.equal(e.data.tone, 'line'); assert.ok(e.data.amount.includes(app.fmt.compactLong(app.model.totals.total))); prevTokens = journey.reach.tokens; return; }
      const ring = known.get(e.id);
      assert.ok(ring, `고리 ${e.id} 는 app.journey.rings 에 있다`);
      assert.equal(e.data.name, app.t(ring.labelKey));
      assert.equal(e.data.amount, app.t(ring.estimate ? 'story.beyond.tokensAbout' : 'story.beyond.tokens', { count: ring.tokens, tokens: app.fmt.compactLong(ring.tokens) }));
      assert.equal(Boolean(ring.exceeded), i < you, '넘어선 고리는 내 줄 앞에, 아직 못 넘은 고리는 뒤에');
      assert.equal(e.data.tone, ring.exceeded ? 'gold' : 'violet', '금색은 이룬 것에만');
      assert.ok(ring.tokens >= prevTokens, '작은 것부터 큰 것으로');
      assert.ok(e.at >= prevAt + 1.5 || prevAt === 0, '고리는 하나씩, 읽을 틈을 두고 켜진다');
      // 카메라가 그 고리 앞에 와 있을 때 켜진다: 이름이 켜지는데 고리가 화면 밖이면 무엇을 말하는지 알 수 없다
      const log = director.state(beyond.start + e.at, director.createState()).camera.log;
      assert.ok(log >= ring.log - 0.05, `${e.id}: 켜질 때 고리가 화면 안에 있다 (${log.toFixed(2)} / ${ring.log.toFixed(2)})`);
      prevTokens = ring.tokens; prevAt = e.at;
      // 몇 배인지는 유효숫자 두 자리의 어림값이다
      if (!ring.exceeded) assert.ok(e.data.value.includes(app.fmt.approx(Number((ring.tokens / journey.reach.tokens).toPrecision(2)), 2)), e.data.value);
    });
    // 지평선: 목록이 다 켜지고 나서, 숫자가 무엇인지 말하는 문장과 함께 나온다. 다른 줄 이야기를 하던 문장은 그때 물러난다.
    const [others, claim, hero, note] = beyond.lines;
    assert.equal(claim.text, app.t('story.beyond.horizon')); assert.equal(claim.swap, true);
    assert.ok(others.until <= claim.at + 1e-9 && claim.at < hero.at && hero.at < note.at);
    assert.ok(claim.at >= prevAt + 1, '마지막 고리를 읽을 틈');
    const horizon = journey.stages.find((s) => app.t(s.labelKey) === note.text);
    assert.ok(horizon && !horizon.reached, '아직 닿지 못한 단계'); assert.equal(hero.text, app.fmt.distance(horizon.m, { long: true }));
    assert.ok(horizon.m > Math.max(journey.reach.m, ...journey.rings.map((r) => r.m)), '어느 줄보다도 멀다: "아직 어느 줄도"가 사실이다');
    assert.ok(beyond.camera.toLog > journey.viewLog && beyond.camera.toLog <= 26.7 + 1e-9);
    assert.ok(beyond.camera.toLog > horizon.log, '지평선을 지나서 멈춘다');
    const end = director.state(beyond.start + beyond.settle, director.createState());
    assert.ok(Math.abs(end.camera.log - beyond.camera.toLog) < 0.01, '다 나온 시점에는 카메라가 서 있다');
    assert.equal(end.lines[0].alpha, 0, '다른 줄의 문장은 사라졌다'); assert.ok(end.lines.slice(1).every((l) => l.alpha > 0.99));
  });
}

test('beyond: 많이 쓴 사람의 장면이 더 짧거나 고리가 더 빨리 켜지지 않는다', () => {
  const of = (fixture) => { const b = make(fixture).slides.find((s) => s.id === 'beyond'); return { n: b.events.length, ats: b.events.filter((e) => e.id !== 'you').map((e) => e.at), duration: b.duration }; };
  const tiny = of('tiny'), huge = of('huge');
  assert.deepEqual(huge.ats, tiny.ats); assert.ok(Math.abs(huge.duration - tiny.duration) < 1.5);
});

test('읽을 시간: 어느 줄도 다 읽기 전에 사라지지 않는다', () => {
  const { readTime } = timelineModule;
  assert.ok(Math.abs(readTime('가나다라마바사아자차카타') - 1) < 1e-9); assert.ok(Math.abs(readTime('x'.repeat(20)) - 1) < 1e-9);
  for (const fixture of FIXTURES) for (const lang of ['en', 'ko']) {
    const { app, director, slides } = make(fixture, lang);
    app.rank = { stats: MOCK_STATS }; director.rebuild();
    for (const s of director.timeline.slides) s.lines.forEach((l, i) => {
      let seen = 0;
      for (let local = 0; local < s.duration; local += 0.05) if (director.state(s.start + local, director.createState()).lines[i].alpha >= 0.6) seen += 0.05;
      const need = l.count ? 2 : readTime(l.text);
      assert.ok(seen >= need - 0.05, `${fixture} ${lang} ${s.id}: "${l.text}" 는 ${need.toFixed(1)}초가 드는데 ${seen.toFixed(1)}초만 보인다`);
    });
    assert.ok(slides.length > 0);
  }
});

test('glide: 되돌아가지 않고, 점을 제때 지나며, 그 앞뒤에서 느려진다', () => {
  const { glide } = timelineModule;
  const times = [0, 1.3, 2.9, 4.5, 8, 9], logs = [10, 12, 12.4, 15, 21, 21], fn = glide(times, logs), at = (t) => 10 + 11 * fn(t / 9);
  times.forEach((t, i) => assert.ok(near(at(t), logs[i], 1e-9), `t=${t}: ${at(t)}`));
  let prev = -1;
  for (let p = 0; p <= 1.0001; p += 0.002) { const v = fn(p); assert.ok(v >= prev - 1e-12 && v <= 1 + 1e-12); prev = v; }
  const speed = (t) => (at(t + 0.02) - at(t - 0.02)) / 0.04;
  assert.ok(speed(1.3) < speed(0.65) * 0.5 && speed(1.3) < speed(2.1), '고리 앞에서 느려진다');
  assert.equal(fn(-1), 0); assert.equal(fn(2), 1);
});

// 큰 이야기 자료는 바뀐다(고리가 훨씬 많아지고 이름이 길어진다): 가짜 고리로 확인한다.
function withRings(fixture, lang, count, { passed = 0, label = null } = {}) {
  const made = make(fixture, lang);
  const { app, director } = made, total = app.model.totals.total;
  const rings = [];
  for (let i = 0; i < count; i++) {
    const tokens = i < passed ? total / 10 ** (passed - i) : total * 10 ** (0.4 + (i - passed) * 0.55);
    rings.push({ id: `fake-${i}`, tokens, ...app.journey.at(tokens), kind: 'fake', asOf: null, estimate: i % 2 === 0, exceeded: total >= tokens, labelKey: label ? label(i) : app.journey.rings[i % app.journey.rings.length].labelKey, source: '' });
  }
  app.journey = { ...app.journey, rings };
  made.warned = capture(() => director.rebuild());
  made.slides = director.timeline.slides;
  return made;
}

test('pickRings: 많으면 고른다 — 지난 것 가운데 가장 큰 것, 바로 다음 것, 가장 큰 것', () => {
  const { pickRings } = timelineModule;
  const ring = (i, exceeded, log = i) => ({ id: `r${i}`, log, exceeded });
  const few = [ring(1, true), ring(2, false), ring(3, false)];
  assert.equal(pickRings(few, 4), few, '적으면 그대로');
  const many = [];
  for (let i = 0; i < 16; i++) many.push(ring(i, i < 6, i < 6 ? i : i * 1.5));
  const picked = pickRings(many, 4);
  assert.equal(picked.length, 4);
  assert.deepEqual(picked.map((r) => many.indexOf(r)), [...picked.map((r) => many.indexOf(r))].sort((a, b) => a - b), '순서를 지킨다');
  assert.equal(new Set(picked).size, 4);
  assert.ok(picked.includes(many[5]), '지난 것 가운데 가장 큰 것');
  assert.equal(picked.filter((r) => r.exceeded).length, 1);
  assert.ok(picked.includes(many[6]), '바로 다음 것'); assert.ok(picked.includes(many[15]), '가장 큰 것');
  // 모두 지났으면 큰 것부터, 하나도 못 지났으면 처음과 끝을 넣고 고르게
  assert.deepEqual(pickRings(many.map((r) => ({ ...r, exceeded: true })), 4).map((r) => r.id), ['r12', 'r13', 'r14', 'r15']);
  const none = pickRings(many.map((r) => ({ ...r, exceeded: false })), 5);
  assert.equal(none.length, 5); assert.equal(none[0].id, 'r0'); assert.equal(none[4].id, 'r15');
  for (let n = 1; n <= 16; n++) { const got = pickRings(many, n); assert.equal(got.length, n); assert.equal(new Set(got).size, n); }
  // 지난 것이 많고 남은 것이 적으면 남은 것은 모두 넣는다
  const late = many.map((r, i) => ({ ...r, exceeded: i < 14 }));
  assert.deepEqual(pickRings(late, 4).map((r) => r.id), ['r12', 'r13', 'r14', 'r15']);
});

test('beyond: 고리가 열여섯 개여도 목록은 네 줄, 내 줄은 언제나 들어간다', () => {
  for (const [fixture, passed] of [['tiny', 0], ['medium', 3], ['huge', 9], ['huge', 16]]) {
    const { app, slides, warned } = withRings(fixture, 'en', 16, { passed });
    assert.deepEqual(warned, []);
    const beyond = slides.find((s) => s.id === 'beyond'), rings = beyond.events.filter((e) => e.type === 'ring');
    const tag = `${fixture} · 지난 고리 ${passed}`;
    assert.ok(rings.length <= 4, `${tag}: ${rings.length}줄`);
    assert.equal(rings.filter((e) => e.id === 'you').length, 1, tag);
    const real = rings.filter((e) => e.id !== 'you');
    assert.equal(real.length, 3, tag);
    const sorted = app.journey.rings, ahead = sorted.filter((r) => !r.exceeded), behind = sorted.filter((r) => r.exceeded);
    if (ahead.length) { assert.ok(real.some((e) => e.id === ahead[0].id), `${tag}: 바로 다음 고리`); assert.ok(real.some((e) => e.id === ahead.at(-1).id), `${tag}: 가장 큰 고리`); }
    if (behind.length) assert.ok(real.some((e) => e.id === behind.at(-1).id), `${tag}: 지난 것 가운데 가장 큰 고리`);
    for (const e of beyond.events) assert.ok(e.at >= 0 && e.at + e.duration <= beyond.duration + 1e-9, `${tag}: ${e.id}`);
    // 남은 고리가 없으면 "다른 줄들은 이쯤에서 끝난다"고 말하지 않는다
    assert.equal(beyond.lines[0].text, app.t(ahead.length ? 'story.beyond.context' : 'story.beyond.contextPassed'), tag);
    assert.ok(beyond.aria.includes(app.t('story.beyond.you')));
  }
  // 고리가 하나도 없으면 견줄 것이 없다: 목록 없이 지평선만 남는다
  const none = withRings('small', 'ko', 0);
  const beyond = none.slides.find((s) => s.id === 'beyond');
  assert.deepEqual(none.warned, []);
  assert.deepEqual(beyond.events.filter((e) => e.type === 'ring').map((e) => e.id), ['you']); assert.equal(beyond.exhibit, null);
  assert.equal(beyond.lines[0].text, none.app.t('story.beyond.contextPlain'));
});

test('환산한 값은 유효숫자 두 자리의 어림값으로 적는다 (책 · 읽는 시간)', () => {
  for (const fixture of FIXTURES) {
    for (const lang of ['en', 'ko']) {
      const { app, slides } = make(fixture, lang);
      const books = slides.find((s) => s.id === 'books'), b = app.journey.books;
      const unit = b.novels >= 1 ? 'novels' : b.pages >= 1 ? 'pages' : 'words';
      const rounded = Math.max(1, Math.round(Number(b[unit].toPrecision(2))));
      const hero = books.lines.find((l) => l.style === 'hero').text;
      assert.ok(hero.includes(rounded >= 1e6 ? app.fmt.compactLong(rounded) : app.fmt.full(rounded)), `${fixture} ${lang}: ${hero}`);
      const note = books.lines.find((l) => l.style === 'note').text;
      assert.doesNotMatch(note, /\d[.,]\d{3}[.,]\d|\d{3}[.,]\d(?!\d)/, `${fixture} ${lang}: 읽는 시간이 너무 자세하다 (${note})`);
      // 숫자만 뽑으면 유효숫자가 둘을 넘지 않는다
      const digits = (note.match(/[\d.,]+/)?.[0] ?? '').replace(/[.,]/g, '').replace(/0+$/, '');
      assert.ok(digits.length <= 2, `${fixture} ${lang}: ${note}`);
    }
  }
});

test('정직하게: 기록이 빠졌을 수 있으면 합계는 "적어도", 여러 해에 걸친 날짜에는 해를 적는다', () => {
  for (const lang of ['en', 'ko']) {
    for (const fixture of FIXTURES) {
      const { app, slides } = make(fixture, lang);
      const lower = app.model.lowerBound;
      assert.equal(lower, app.model.months.some((m) => m.incomplete) || (app.payload.coverage ?? []).some((c) => c.status === 'partial' || c.status === 'unavailable') || (app.payload.sources ?? []).some((x) => x.status === 'error'));
      const total = slides.find((s) => s.id === 'total'), period = timelineModule.periodLabel(app);
      assert.equal(total.lines[0].text, app.t(lower ? 'story.total.contextAtLeast' : 'story.total.context', { period }), `${fixture} ${lang}`);
      assert.ok(total.aria.startsWith(total.lines[0].text));
      const years = app.model.firstDate.slice(0, 4) !== app.model.lastDate.slice(0, 4), streak = app.model.records.longestStreak;
      const note = slides.find((s) => s.id === 'records').lines.find((l) => l.style === 'note')?.text ?? '';
      if (streak?.days > 1) assert.ok(note.includes((years ? app.fmt.date : app.fmt.dateShort)(streak.end)), `${fixture} ${lang}: ${note}`);
    }
    // 빠진 달이 없는 기록에는 "적어도"가 붙지 않는다
    const whole = make('medium', lang, '', { ...load('medium'), claudeCompleteFrom: null, coverage: [] });
    assert.equal(whole.slides.find((s) => s.id === 'total').lines[0].text, whole.app.t('story.total.context', { period: timelineModule.periodLabel(whole.app) }));
  }
  assert.equal(make('huge').app.model.firstDate.slice(0, 4) !== make('huge').app.model.lastDate.slice(0, 4), true, 'huge 는 여러 해에 걸친다');
  assert.ok(make('medium').app.model.months.some((m) => m.incomplete), 'medium 에는 기록이 빠졌을 수 있는 달이 있다');
});

test('tag: 칩은 문장이 나온 뒤에 켜지고, 금색은 기록에만 쓴다', () => {
  for (const fixture of FIXTURES) {
    const { slides } = make(fixture);
    for (const s of slides) for (const e of s.events) {
      if (e.type !== 'tag') continue;
      assert.equal(typeof e.data.text, 'string'); assert.ok(e.data.text.length > 0 && e.data.text.length <= 40, `${s.id}: 칩은 짧다`);
      assert.ok(['line', 'gold', 'violet', 'muted'].includes(e.data.tone));
      assert.ok(e.at >= 1, `${s.id}: 칩이 너무 일찍 켜진다`);
      if (e.data.tone === 'gold') assert.equal(s.id, 'records', '금색 칩은 records 에서만');
    }
  }
});

// ── state(time) ───────────────────────────────────────────────────────────────────────────────────
test('state(time) 은 순수하다: 같은 시각은 언제 물어도 같은 답', () => {
  for (const fixture of ['tiny', 'medium', 'huge']) {
    const { director } = make(fixture, 'ko');
    const times = [];
    for (let t = 0; t <= director.duration + 0.5; t += 0.37) times.push(t);
    const forward = times.map((t) => snap(director.state(t, director.createState())));
    // 거꾸로, 그리고 같은 out 을 되풀이해 쓰면서
    const out = director.createState();
    for (let i = times.length - 1; i >= 0; i--) assert.equal(snap(director.state(times[i], out)), forward[i], `t=${times[i].toFixed(2)}`);
    // 띄엄띄엄 건너뛰어도, out 없이(디렉터의 임시 객체로) 물어도
    for (const i of [7, 3, 40, 12, 3, times.length - 1, 0]) if (i < times.length) assert.equal(snap(director.state(times[i])), forward[i]);
    // 디렉터의 재생 위치를 옮겨도 답은 같다
    director.seek(director.duration * 0.6);
    for (const i of [0, 9, 33]) if (i < times.length) assert.equal(snap(director.state(times[i], out)), forward[i]);
    // 새로 만든 디렉터도 같은 답을 낸다 (숨은 상태가 없다)
    const again = make(fixture, 'ko').director;
    for (const i of [0, 5, 20, times.length - 1]) if (i < times.length) assert.equal(snap(again.state(times[i], again.createState())), forward[i]);
    // 시간 밖은 처음과 끝으로 붙는다
    assert.equal(snap(director.state(-3, out)), snap(director.state(0, director.createState())));
  }
});

test('state(time): 줄은 intro 와 total 에서 자라고 그 뒤로는 다 자라 있다', () => {
  for (const fixture of FIXTURES) {
    const { app, director, slides } = make(fixture);
    const total = slides.find((s) => s.id === 'total'), zoom = slides.find((s) => s.id === 'zoom'), full = app.journey.reach.tokens;
    let prev = 0, seen = 0;
    for (let t = 0; t < zoom.start; t += 0.05) {
      const tokens = director.state(t, director.createState()).reachTokens;
      assert.equal(typeof tokens, 'number', `t=${t.toFixed(2)}`);
      assert.ok(tokens >= prev - 1e-6 && tokens <= full + 1e-6, `t=${t.toFixed(2)}: ${tokens}`);
      prev = tokens; seen++;
    }
    assert.ok(seen > 50);
    assert.ok(director.state(0, director.createState()).reachTokens < full * 0.5 || full < 100, '처음에는 줄이 거의 없다');
    assert.equal(director.state(total.start + total.duration - 0.05, director.createState()).reachTokens, full, 'total 이 끝날 때 줄은 다 자랐다');
    for (let t = zoom.start + 0.01; t < director.duration; t += 0.9) assert.equal(director.state(t, director.createState()).reachTokens, null);
  }
});

test('state(time): 마지막 슬라이드는 제자리에 멈춘다', () => {
  const { director, slides } = make('small');
  const last = slides.at(-1), s = director.state(last.start + last.settle, director.createState());
  assert.equal(s.slide.id, 'summary');
  assert.ok(Math.abs(s.camera.log - last.camera.toLog) < 0.01);
  assert.ok(s.lines.every((l) => l.alpha > 0.99), '끝 장면의 줄은 사라지지 않는다');
  const end = director.state(director.duration + 5, director.createState());
  assert.equal(end.slide.id, 'summary'); assert.ok(end.lines.every((l) => l.alpha > 0.99));
});

// ── 줄바꿈 ────────────────────────────────────────────────────────────────────────────────────────
// 가짜 캔버스: 글자 폭 = 글꼴 크기 × (전각 1, 그 밖 0.56)
const WIDE = /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;
function fakeCtx() {
  return {
    font: '500 10px sans-serif', direction: 'ltr',
    measureText(text) { const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 10); let w = 0; for (const ch of String(text)) w += WIDE.test(ch) ? size : size * 0.56; return { width: w }; },
    createLinearGradient() { return { addColorStop() {} }; },
  };
}

test('줄바꿈: 덩이는 빈칸에서 끊고, 문장부호는 줄 머리에 오지 않는다', () => {
  const { breakAtoms, wrapText, balanceText } = captionsModule;
  const cases = [
    ['Print every token as one line of text.', 'en'], ['내가 쓴 토큰을 한 줄로 인쇄한다면.', 'ko'], ['10.3조 토큰 · 1억km', 'ko'],
    ['Somewhere between the top 6.8% and the top 35%.', 'en'], ['Longest streak: 41 days in a row, Mar 6 – Apr 15', 'en'], ['اطبع كل رمز في سطر واحد.', 'ar'],
    ['我用过的所有令牌排成一行（大约）。', 'zh'], ['トークンを一行に印刷したら、どこまで届くでしょうか。', 'ja'], ['ถ้าพิมพ์โทเค็นทั้งหมดเป็นบรรทัดเดียว', 'th'],
  ];
  for (const [text, locale] of cases) {
    const atoms = breakAtoms(text, locale);
    assert.equal(atoms.join(''), text, '덩이를 이으면 원문이다');
    for (const atom of atoms) {
      assert.ok(atom.trim().length > 0, '빈 덩이는 없다');
      assert.doesNotMatch(atom, /^[\s.,:;!?%)\]}·–—…。、，）」』]/u, `줄 머리에 올 수 없는 글자: "${atom}" (${text})`);
      assert.doesNotMatch(atom.trimEnd(), /[([{（「『]$/u, `줄 끝에 올 수 없는 글자: "${atom}"`);
    }
    const ctx = fakeCtx();
    for (const width of [60, 90, 140, 220, 400]) {
      const rows = wrapText(ctx, text, width, locale);
      assert.equal(rows.join('').replace(/\s/g, ''), text.replace(/\s/g, ''), '글자를 잃지 않는다');
      for (const row of rows) {
        assert.equal(row, row.trim(), '줄 끝의 빈칸은 뗀다');
        assert.ok(ctx.measureText(row).width <= width + 1e-6 || [...row].length === 1, `"${row}" 가 ${width} 을 넘는다`);
      }
      const balanced = balanceText(ctx, text, width, locale);
      assert.ok(balanced.length === rows.length || (/·/.test(text) && balanced.length < rows.length), '고르게 나눠도 줄 수는 늘지 않는다'); // 가운뎃점에서 나누면 점이 빠져 한 줄 줄기도 한다
      for (const row of balanced) assert.ok(ctx.measureText(row).width <= width + 1e-6 || [...row].length === 1);
    }
  }
  // 띄어 쓰는 글은 낱말 안에서 끊지 않는다
  assert.deepEqual(breakAtoms('내가 쓴 토큰을 한 줄로', 'ko'), ['내가 ', '쓴 ', '토큰을 ', '한 ', '줄로']);
  assert.deepEqual(breakAtoms('10.3조 토큰 · 1억km', 'ko'), ['10.3조 ', '토큰 · ', '1억km'], '가운뎃점은 앞 낱말에 붙는다');
  // 숫자와 그 구분 기호는 끊지 않는다
  assert.deepEqual(breakAtoms('10,279,040,945,437 tokens', 'en'), ['10,279,040,945,437 ', 'tokens']);
  assert.deepEqual(breakAtoms('Top 0.012%', 'en'), ['Top ', '0.012%']);
});

test('줄바꿈: 긴 이름은 붙임표 뒤에서, 그래도 넘치면 글자 단위로 끊는다', () => {
  const { breakAtoms, wrapText, balanceText, fitText } = captionsModule;
  const ctx = fakeCtx();
  const name = 'claude-sonnet-5-5-20260101-preview-extended';
  assert.ok(breakAtoms(name, 'en').length > 2);
  assert.ok(breakAtoms(name, 'en').every((a, i, all) => i === all.length - 1 || a.endsWith('-')));
  assert.deepEqual(breakAtoms('gpt-5', 'en'), ['gpt-5'], '짧은 이름은 끊지 않는다');
  const rows = wrapText(ctx, name, 120, 'en');
  assert.ok(rows.length >= 2); assert.equal(rows.join(''), name);
  for (const row of rows) assert.ok(ctx.measureText(row).width <= 120);
  const long = 'Supercalifragilisticexpialidocious';
  const cut = wrapText(ctx, long, 50, 'en');
  assert.equal(cut.join(''), long); assert.ok(cut.length > 3);
  for (const row of cut) assert.ok(ctx.measureText(row).width <= 50);
  // 자소 묶음(이모지 · 결합 문자)은 쪼개지 않는다
  const flags = '👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦';
  for (const row of wrapText(ctx, flags, 70, 'en')) assert.equal(row.length % 11, 0, '가족 이모지는 통째로');
  // 두세 줄은 고르게: 마지막 줄에 낱말 하나만 남지 않는다
  const two = balanceText(ctx, 'Print every token as one line of text.', 190, 'en');
  assert.equal(two.length, 2);
  assert.ok(Math.abs(ctx.measureText(two[0]).width - ctx.measureText(two[1]).width) < 60, JSON.stringify(two));
  // 한 줄에 넣어야 하는 글은 줄임표로
  const fitted = fitText(ctx, 'Google, all products, one month (Oct 2025)', 120, 'en');
  assert.ok(fitted.endsWith('…')); assert.ok(ctx.measureText(fitted).width <= 120);
  assert.equal(fitText(ctx, 'short', 120, 'en'), 'short');
  assert.equal(fitText(ctx, '구글 전 제품, 한 달 (2025년 10월)', 1000, 'ko'), '구글 전 제품, 한 달 (2025년 10월)');
});

// ── 오도미터 ──────────────────────────────────────────────────────────────────────────────────────
test('오도미터: countAt 은 줄지 않고 정확히 목표에서 끝난다', () => {
  for (const target of [0, 1, 9, 42050, 2768270190, 10279040945437, Number.MAX_SAFE_INTEGER]) {
    let prev = 0;
    for (let p = 0; p <= 1.2; p += 0.01) {
      const v = countAt(target, p);
      assert.ok(Number.isInteger(v) && v >= prev && v <= target, `${target} @ ${p.toFixed(2)} → ${v}`);
      prev = v;
    }
    assert.equal(countAt(target, 1), target); assert.equal(countAt(target, 3), target); assert.equal(countAt(target, 0), 0);
  }
});

test('오도미터: 자릿수 칸은 언어의 숫자와 묶음을 그대로 따른다', () => {
  const total = 10279040945437;
  for (const [locale, sample] of [['en-US', '10,279,040,945,437'], ['de-DE', '10.279.040.945.437'], ['hi-IN', '1,02,79,04,09,45,437'], ['ar-EG', null], ['fa-IR', null], ['bn-BD', null], ['ko-KR', '10,279,040,945,437']]) {
    const nf = new Intl.NumberFormat(locale), full = (n) => nf.format(n), text = full(total);
    if (sample && !/[^\x00-\x7F]/.test(text)) assert.equal(text, sample);
    const glyphs = digitGlyphs(full);
    assert.equal(glyphs.length, 10); assert.equal(new Set(glyphs).size, 10, `${locale}: 숫자 열 개가 서로 다르다`);
    const { cells, digits } = digitCells(text, glyphs);
    assert.equal(cells.map((c) => c.ch).join(''), text, `${locale}: 칸을 이으면 원문`);
    assert.equal(digits, 14, `${locale}: 자릿수`);
    assert.equal(cells.filter((c) => c.digit >= 0).map((c) => c.digit).join(''), String(total), `${locale}: 숫자의 값`);
    assert.deepEqual(cells.filter((c) => c.digit >= 0).map((c) => c.index), Array.from({ length: 14 }, (_, i) => i), '자리 번호는 왼쪽부터');
    for (const c of cells) if (c.digit >= 0) assert.equal(c.ch, glyphs[c.digit]); else assert.equal(c.index, -1);
  }
  // 한 자리 수, 0
  const en = (n) => new Intl.NumberFormat('en-US').format(n);
  assert.equal(digitCells(en(7), digitGlyphs(en)).digits, 1);
  assert.deepEqual(digitCells(en(0), digitGlyphs(en)).cells.map((c) => c.digit), [0]);
});

test('오도미터: 바퀴는 왼쪽부터 멈추고, 끝나면 정확히 제 숫자다', () => {
  const count = 14;
  for (let index = 0; index < count; index++) {
    for (const digit of [0, 3, 9]) {
      assert.equal(rollAt(digit, index, count, 1), digit);
      assert.equal(rollAt(digit, index, count, 1.5), digit);
      assert.ok(rollAt(digit, index, count, 0) < digit, '처음에는 구르는 중');
      let prev = -Infinity;
      for (let p = 0; p <= 1; p += 0.02) { const pos = rollAt(digit, index, count, p); assert.ok(pos >= prev - 1e-9 && pos <= digit + 1e-9, '위로만 구른다'); prev = pos; }
    }
  }
  // 멈추는 시각: 첫 자리는 LOCK_FIRST, 마지막 자리는 1
  assert.equal(rollAt(5, 0, count, LOCK_FIRST), 5);
  assert.ok(rollAt(5, 0, count, LOCK_FIRST - 0.05) < 5);
  assert.ok(rollAt(5, count - 1, count, 0.97) < 5);
  const lockOf = (index) => { for (let p = 0; p <= 1.0001; p += 0.005) if (rollAt(5, index, count, p) === 5) return p; return 2; };
  for (let i = 1; i < count; i++) assert.ok(lockOf(i) >= lockOf(i - 1), `${i}번째 자리는 앞자리보다 먼저 멈추지 않는다`);
  assert.equal(rollAt(4, 0, 1, 1), 4, '한 자리 수');
  // 바퀴의 숫자는 0–9 를 돈다
  assert.equal(wheelDigit(3.4), 3); assert.equal(wheelDigit(-0.5), 9); assert.equal(wheelDigit(-13.2), 6); assert.equal(wheelDigit(10), 0);
});

// ── 자막 배치 ─────────────────────────────────────────────────────────────────────────────────────
// 실제 캔버스 없이 배치만 계산한다(가짜 글자 폭). 넘침·겹침·가운데 침범을 화면 크기와 언어마다 확인한다.
const SIZES = [
  { w: 1440, h: 900, dpr: 1, safe: { top: 56, right: 44, bottom: 8, left: 4 } },
  { w: 1920, h: 1080, dpr: 1, safe: { top: 56, right: 44, bottom: 8, left: 4 } },
  { w: 1080, h: 1920, dpr: 1, safe: { top: 56, right: 44, bottom: 8, left: 4 } },
  { w: 390, h: 844, dpr: 2, safe: { top: 56, right: 30, bottom: 64, left: 4 } },
  { w: 320, h: 568, dpr: 2, safe: { top: 56, right: 30, bottom: 64, left: 4 } },
];
for (const fixture of ['tiny', 'huge']) {
  for (const lang of ['en', 'ko', 'ar']) {
    test(`자막 배치 ${fixture} · ${lang}: 넘치지 않고, 겹치지 않고, 가운데를 비운다`, () => {
      const { app, director } = make(fixture, lang);
      app.rank = { stats: MOCK_STATS };
      capture(() => director.rebuild()); // ar 에는 아직 번역이 없는 키가 있다(영어로 대신한다)
      const rtl = app.lang.dir === 'rtl';
      assert.equal(rtl, lang === 'ar');
      for (const size of SIZES) {
        app.engine = { labels: { safe: size.safe } };
        const captions = captionsModule.createCaptions(app);
        const overlay = { ctx: fakeCtx(), width: size.w * size.dpr, height: size.h * size.dpr, dpr: size.dpr };
        const W = overlay.width, H = overlay.height, tall = size.w / size.h < 1.2, where = `${size.w}x${size.h}`;
        for (const slide of director.timeline.slides) {
          const lay = captions.layoutOf(slide, overlay), tag = `${slide.id} @ ${where}`;
          assert.equal(captions.layoutOf(slide, overlay), lay, '배치는 한 번만 계산한다');
          assert.equal(lay.lines.length, slide.lines.length);
          // 문장 덩어리: 화면과 안전 영역 안
          assert.ok(lay.bx >= size.safe.left * size.dpr - 0.5 && lay.bx + lay.bw <= W - size.safe.right * size.dpr + 0.5, `${tag}: 문장이 옆으로 넘친다 (${lay.bx}, ${lay.bw})`);
          assert.ok(lay.by + lay.bh <= H - size.safe.bottom * size.dpr + 0.5, `${tag}: 문장이 아래 막대에 걸린다`);
          assert.ok(lay.by >= H * (tall ? 0.6 : 0.52), `${tag}: 문장이 화면 가운데(주인공)를 덮는다 (by ${Math.round(lay.by)} / ${H})`);
          for (let i = 0; i < lay.lines.length; i++) {
            const line = lay.lines[i], src = slide.lines[i];
            assert.ok(line.rows.length >= 1 && line.rows.length <= (src.style === 'hero' ? 2 : 3), `${tag}: ${src.style} 줄이 ${line.rows.length}줄`);
            if (src.count) assert.equal(line.rows.length, 1, '숫자는 한 줄');
            for (const w of line.widths) assert.ok(w <= lay.bw + 0.5 && w <= W, `${tag}: "${src.text}" 가 넘친다`);
            assert.ok(line.size >= 11 * size.dpr, `${tag}: 글자가 너무 작다 (${(line.size / size.dpr).toFixed(1)}px, "${src.text}")`);
          }
          const hero = lay.lines[slide.lines.findIndex((l) => l.style === 'hero')];
          for (const line of lay.lines) assert.ok(line.size <= hero.size + 0.01, `${tag}: hero 가 가장 크다`);
          // 그림: 화면 안, 문장과 겹치지 않는다
          const ex = lay.ex;
          if (slide.exhibit) assert.ok(ex, `${tag}: 그림이 놓인다`);
          if (!ex) continue;
          assert.ok(ex.x >= -0.5 && ex.x + ex.w <= W + 0.5 && ex.y >= size.safe.top * size.dpr - 0.5 && ex.y + ex.h <= H + 0.5, `${tag}: 그림이 화면을 벗어난다`);
          if (tall) {
            assert.ok(ex.y + ex.h <= lay.by - 8, `${tag}: 그림(위)과 문장(아래)이 겹친다`);
            assert.ok(ex.y + ex.h <= H * (size.h < 600 ? 0.46 : 0.42), `${tag}: 그림이 가운데(주인공)를 덮는다 (${Math.round(ex.y + ex.h)} / ${H})`);
          } else {
            const gap = rtl ? lay.bx - (ex.x + ex.w) : ex.x - (lay.bx + lay.bw);
            assert.ok(gap >= 8, `${tag}: 그림과 문장이 겹친다 (틈 ${Math.round(gap)})`);
            assert.ok(ex.y >= H * 0.5, `${tag}: 그림이 가운데(주인공)를 덮는다`);
            assert.equal(rtl ? ex.x < W / 2 : ex.x > W / 2, true, `${tag}: 그림은 끝 쪽에`);
          }
          if (ex.type === 'list') {
            assert.ok(ex.rows.length >= 1 && ex.rows.length <= 6);
            const ctx = overlay.ctx;
            for (const row of ex.rows) {
              ctx.font = ex.nameFont; const nw = ctx.measureText(row.name).width;
              ctx.font = ex.valueFont; const vw = ctx.measureText(row.value).width;
              assert.ok(ex.mark + nw + vw <= ex.w - ex.pad * 2 + 0.5, `${tag}: 목록의 "${row.name}" · "${row.value}" 가 넘친다`);
            }
          }
        }
      }
    });
  }
}

test('자막 배치: 아주 긴 모델·에이전트 이름도 두 줄 안에서 끝난다', () => {
  const days = {
    '2026-12-21': { claude: [{ m: 'anthropic/claude-opus-5-5-preview-extended-thinking-long-context-experimental-latest', i: 900000, o: 50000, w: 0, r: 0, c: 1 }] },
    '2026-12-22': { 'an-agent-with-a-very-long-identifier-for-testing': [{ m: 'x', i: 1200, o: 850, w: 9000, r: 31000, c: 0.06 }] },
  };
  for (const lang of ['en', 'ko', 'ar']) {
    const { app, director } = make('tiny', lang, '', { ...load('tiny'), days });
    for (const size of SIZES) {
      app.engine = { labels: { safe: size.safe } };
      const captions = captionsModule.createCaptions(app);
      const overlay = { ctx: fakeCtx(), width: size.w * size.dpr, height: size.h * size.dpr, dpr: size.dpr };
      for (const id of ['model', 'agents', 'summary']) {
        const slide = director.timeline.slides.find((s) => s.id === id), lay = captions.layoutOf(slide, overlay), tag = `${id} @ ${size.w}x${size.h} ${lang}`;
        const hero = lay.lines[slide.lines.findIndex((l) => l.style === 'hero')];
        assert.ok(hero.rows.length <= 2, `${tag}: hero ${hero.rows.length}줄`);
        for (const w of hero.widths) assert.ok(w <= overlay.width - (size.safe.left + size.safe.right) * size.dpr, `${tag}: hero 가 화면을 넘는다`);
        assert.ok(lay.by >= overlay.height * 0.45 && lay.by + lay.bh <= overlay.height, `${tag}: 덩어리가 화면 아래쪽에 있다`);
        if (lay.ex?.type === 'list') for (const row of lay.ex.rows) {
          overlay.ctx.font = lay.ex.nameFont; const nw = overlay.ctx.measureText(row.name).width;
          overlay.ctx.font = lay.ex.valueFont; const vw = overlay.ctx.measureText(row.value).width;
          assert.ok(lay.ex.mark + nw + vw <= lay.ex.w - lay.ex.pad * 2 + 0.5, `${tag}: 목록의 이름이 넘친다`);
        }
      }
    }
  }
});

test('자막 배치: 고리가 많고 이름이 길어도 비교 목록은 제자리에 (이름은 두 줄까지, 그래도 넘치면 줄임표)', () => {
  // 실제 자료에 올 법한 긴 이름 대신, 표에 있는 긴 문장을 고리 이름으로 쓴다.
  const LONG = ['rank.basis.blend', 'rank.about', 'journey.ring.google-month'];
  for (const lang of ['en', 'ko', 'ar']) {
    const { app, slides } = withRings('huge', lang, 16, { passed: 5, label: (i) => LONG[i % LONG.length] });
    const beyond = slides.find((s) => s.id === 'beyond');
    let wrapped = 0;
    for (const size of SIZES) {
      app.engine = { labels: { safe: size.safe } };
      const captions = captionsModule.createCaptions(app);
      const overlay = { ctx: fakeCtx(), width: size.w * size.dpr, height: size.h * size.dpr, dpr: size.dpr };
      const W = overlay.width, H = overlay.height, tall = size.w / size.h < 1.2, tag = `${size.w}x${size.h} ${lang}`;
      const lay = captions.layoutOf(beyond, overlay), ex = lay.ex, ctx = overlay.ctx;
      assert.equal(ex.type, 'list'); assert.equal(ex.rings, true);
      assert.ok(ex.rows.length >= 2 && ex.rows.length <= 6, `${tag}: ${ex.rows.length}줄`);
      assert.ok(ex.x >= -0.5 && ex.x + ex.w <= W + 0.5 && ex.y >= size.safe.top * size.dpr - 0.5 && ex.y + ex.h <= H + 0.5, `${tag}: 목록이 화면을 벗어난다`);
      if (tall) { assert.ok(ex.y + ex.h <= lay.by - 8, `${tag}: 문장과 겹친다`); assert.ok(ex.y + ex.h <= H * (size.h < 600 ? 0.46 : 0.42) + 0.5, `${tag}: 가운데를 덮는다 (${Math.round(ex.y + ex.h)} / ${H})`); }
      else assert.ok(ex.y >= H * 0.5 - 0.5, `${tag}: 가운데를 덮는다 (${Math.round(ex.y)} / ${H})`);
      let bottom = 0;
      for (const row of ex.rows) {
        assert.ok(near(row.y, bottom, 1e-6), `${tag}: 줄이 차례로 놓인다`);
        bottom = row.y + row.h;
        ctx.font = ex.valueFont; const vw = ctx.measureText(row.value).width;
        ctx.font = ex.nameFont;
        for (const part of [row.name, row.name2]) assert.ok(ex.mark + ctx.measureText(part).width + vw <= ex.w - ex.pad * 2 + 0.5, `${tag}: "${part}" 가 넘친다`);
        assert.ok(row.name.length > 0);
        assert.ok(row.amount.length > 0, `${tag}: 토큰 수`); assert.ok(ex.mark + ctx.measureText(row.amount).width <= ex.w - ex.pad * 2 + 0.5, `${tag}: "${row.amount}" 가 넘친다`);
        if (row.name2) wrapped++;
        assert.ok(near(row.h, ex.rowH + ex.more * (row.name2 ? 2 : 1), 1e-6), `${tag}: 줄의 높이는 글의 줄 수만큼`);
      }
      assert.ok(bottom <= ex.h, `${tag}: 줄이 상자를 벗어난다`);
    }
    assert.ok(wrapped > 0, `${lang}: 긴 이름은 두 줄로 놓인다`);
  }
});

test('자막 배치: 비교 목록의 진짜 고리 이름은 잘리지 않는다 (줄 사이와 note 가 먼저 양보한다)', () => {
  // 이름 끝의 괄호(전망 · 추정 · 본인 집계)가 그 수의 성격을 말한다: 줄임표로 잘리면 추정이 사실처럼 읽힌다.
  // 폭 320 은 보지 않는다: 그만큼 좁으면 둘째 줄까지 다 놓을 높이가 없다. (fakeCtx 는 글자를 실제 글꼴보다 넓게 잰다: 여기서 되면 화면에서도 된다)
  const sizes = SIZES.filter((s) => s.w !== 320);
  for (const fixture of ['tiny', 'small', 'medium', 'huge']) for (const lang of ['en', 'ko']) {
    const { app, director } = make(fixture, lang), beyond = director.timeline.slides.find((s) => s.id === 'beyond');
    for (const size of sizes) {
      app.engine = { labels: { safe: size.safe } };
      const overlay = { ctx: fakeCtx(), width: size.w * size.dpr, height: size.h * size.dpr, dpr: size.dpr };
      const { ex } = captionsModule.createCaptions(app).layoutOf(beyond, overlay);
      for (const row of ex.rows) assert.ok(!`${row.name}${row.name2}`.includes('…'), `${fixture} ${lang} ${size.w}x${size.h}: "${row.name} ${row.name2}"`);
    }
  }
});

test('twoRows: 두 줄을 넘는 글은 둘째 줄을 줄임표로 끝내고, 낱말 사이의 빈칸을 잃지 않는다', () => {
  const { twoRows } = captionsModule;
  const ctx = fakeCtx(); ctx.font = '500 20px sans-serif';
  const text = 'Top user on a public token leaderboard, all-time total (as of late 2026, self-submitted)';
  const short = twoRows(ctx, 'One trillion tokens', 600, 'en');
  assert.deepEqual(short, ['One trillion tokens']);
  const two = twoRows(ctx, text, 600, 'en');
  assert.equal(two.length, 2); assert.equal(two.join(' '), text, '두 줄에 다 들어가면 글을 잃지 않는다');
  const cut = twoRows(ctx, text, 260, 'en');
  assert.equal(cut.length, 2);
  for (const row of cut) assert.ok(ctx.measureText(row).width <= 260, row);
  assert.ok(cut[1].endsWith('…'));
  const kept = `${cut[0]} ${cut[1].slice(0, -1)}`;
  assert.ok(text.startsWith(kept), `원문의 앞부분 그대로다: "${kept}"`);
  // 띄어 쓰지 않는 글은 빈칸 없이 잇는다
  const ja = twoRows(ctx, '公開リーダーボードの最上位ユーザーが提出した全期間の合計トークン数です。確認されていません。', 200, 'ja');
  assert.equal(ja.length, 2); assert.ok(ja[1].endsWith('…')); assert.ok(!/\s/.test(ja.join('')));
});

test('자막 배치: 라벨이 피할 상자는 문장이 보일 때만 선다', () => {
  const { app, director } = make('medium');
  app.engine = { labels: { safe: SIZES[0].safe } };
  const captions = captionsModule.createCaptions(app);
  const overlay = { ctx: fakeCtx(), width: 1440, height: 900, dpr: 1 };
  const zoom = director.timeline.slides.find((s) => s.id === 'zoom');
  const frame = { story: director.state(zoom.start + 0.02, director.createState()), view: { radius: 1 } }, box = { x: 0, y: 0, w: 0, h: 0 };
  assert.equal(captions.blocker(frame, overlay, box), false, '줄이 나오기 전');
  assert.equal(captions.exhibitBlocker(frame, overlay, box), false);
  frame.story = director.state(zoom.start + zoom.settle, director.createState());
  assert.equal(captions.blocker(frame, overlay, box), true);
  const lay = captions.layoutOf(zoom, overlay);
  assert.ok(box.x <= lay.bx && box.y <= lay.by && box.x + box.w >= lay.bx + lay.bw && box.y + box.h >= lay.by + lay.bh, '상자는 문장 덩어리를 덮는다');
  assert.equal(captions.exhibitBlocker(frame, overlay, box), true);
  assert.ok(box.x <= lay.ex.x && box.x + box.w >= lay.ex.x + lay.ex.w);
  assert.equal(captions.blocker({ story: null }, overlay, box), false);
});

test('줄바꿈: 줄바꿈 없는 빈칸에서는 끊지 않는다 (한 줄로 → "한 / 줄로" 방지)', () => {
  assert.deepEqual(captionsModule.breakAtoms('토큰을 한\u00a0줄로 인쇄한다면.', 'ko'), ['토큰을 ', '한\u00a0줄로 ', '인쇄한다면.']);
  assert.equal(captionsModule.breakAtoms('about\u00a012 days', 'en')[0], 'about\u00a012 ');
  const intro = make('medium', 'ko').slides[0];
  assert.ok(intro.lines.some((l) => l.text.includes('한\u00a0줄로')), '첫 장면의 문장이 이 빈칸을 쓴다');
});

test('자막 배치: 자리를 넘겨주는 줄(swap)은 앞 줄과 같은 자리에 놓이고, 둘이 함께 보이지 않는다', () => {
  const { app, director } = make('medium');
  const beyond = director.timeline.slides.find((s) => s.id === 'beyond'), i = beyond.lines.findIndex((l) => l.swap);
  assert.ok(i > 0 && beyond.lines[i - 1].until != null, '먼저 나온 줄이 물러난 자리에 다음 줄이 온다');
  for (const size of SIZES) {
    app.engine = { labels: { safe: size.safe } };
    const lay = captionsModule.createCaptions(app).layoutOf(beyond, { ctx: fakeCtx(), width: size.w * size.dpr, height: size.h * size.dpr, dpr: size.dpr });
    const top = (line) => line.y ?? line.rows[0]?.y;
    assert.ok(Math.abs(top(lay.lines[i]) - top(lay.lines[i - 1])) <= Math.max(lay.lines[i].size, lay.lines[i - 1].size) * 1.6, `${size.w}x${size.h}`);
  }
  for (let t = 0; t < beyond.duration; t += 0.05) {
    const lines = director.state(beyond.start + t, director.createState()).lines;
    assert.ok(Math.min(lines[i].alpha, lines[i - 1].alpha) <= 0.5, `${t.toFixed(2)}초: 두 줄이 겹쳐 보인다`);
  }
});

test('모델 이름: 이야기에는 계정 · 조직 · 프로젝트 · 파일 경로가 나오지 않는다 (영상으로 나갈 수 있다)', () => {
  const ids = ['/Users/jane.doe/models/secret-client/llama-4.gguf', 'ft:gpt-5-mini:acme-legal:contract-review:9abc', 'arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.claude-opus-4-8', 'projects/acme-prod-77/locations/us/publishers/google/models/gemini-3-pro', 'C:\\\\Users\\\\jane\\\\qwen3.gguf', 'acme-crm-bot'];
  const banned = ['jane', 'Users', 'secret-client', 'acme', 'contract-review', '9abc', '123456789012', 'arn:', 'projects/', '/', '\\'];
  for (const lang of ['en', 'ko']) {
    const payload = load('medium'), day = '2026-12-20';
    payload.days[day] = { ...payload.days[day], claude: ids.map((m, i) => ({ m, i: 9e11 - i * 1e11, o: 1, w: 0, r: 0, c: null })) };
    const { app, director } = make('medium', lang, '', payload);
    app.rank = { stats: { ...MOCK_STATS, models: ids.map((model) => ({ model, share: 0.2 })) } };
    director.rebuild();
    const model = director.timeline.slides.find((s) => s.id === 'model');
    assert.ok(model.exhibit.rows.some((r) => r.name === 'claude-opus-4-8') && model.exhibit.rows.some((r) => r.name === 'ft:gpt-5-mini'), JSON.stringify(model.exhibit.rows.map((r) => r.name)));
    for (const s of director.timeline.slides) {
      const seen = [s.aria, ...s.lines.map((l) => l.text), ...(s.exhibit?.rows ?? []).map((r) => r.name), ...s.events.map((e) => e.data?.label ?? e.data?.text ?? '')].join('\n');
      for (const word of banned) if (word !== '/' || s.id === 'model') assert.ok(!seen.includes(word), `${lang} ${s.id}: "${word}" ${seen}`);
    }
  }
});

test('모델 이름: 직접 지은 이름은 가장 많이 썼어도 "그 밖의 모델" 한 줄로 맨 뒤에 놓이고, 그것뿐이면 모델 장면이 없다', () => {
  const row = (m, i) => ({ m, i, o: 0, w: 0, r: 0, c: null });
  const slideOf = (rows, id) => { const { app, director } = make('medium', 'en', '', { ...load('medium'), days: { '2026-12-20': { claude: rows } } }); return { app, slide: director.timeline.slides.find((s) => s.id === id) }; };
  const { app, slide } = slideOf([row('acme-crm-bot', 600), row('acme-payroll', 300), row('claude-opus-5-5', 100)], 'model');
  assert.deepEqual(slide.exhibit.rows.map((r) => [r.name, r.share]), [['claude-opus-5-5', 0.1], [app.t('rank.other.model'), 0.9]]);
  assert.equal(slide.lines.find((l) => l.style === 'hero').text, 'claude-opus-5-5');
  assert.equal(slideOf([row('acme-crm-bot', 600), row('acme-payroll', 300)], 'model').slide, undefined);
});

test('디렉터: 기간을 바꾸면 이야기를 처음부터 들려준다 (멈춰 있었으면 첫 장면의 글이 다 나온 채로)', () => {
  const { app } = make('huge');
  globalThis.window = { addEventListener() {} }; // init 이 글쇠를 거는 곳. 여기서는 버스의 약속만 본다 (글쇠 · 단추는 contract.mjs)
  try { directorModule.init(app); } finally { delete globalThis.window; }
  const d = app.director;
  d.goto('records');
  const all = d.timeline.slides.find((s) => s.id === 'summary').lines.map((l) => l.text).join();
  app.settings.set('period', '2024');
  assert.equal(d.index, 0); assert.equal(d.playing, false);
  assert.ok(near(d.time, d.timeline.slides[0].settle), '빈 책상만 남지 않는다');
  assert.notEqual(d.timeline.slides.find((s) => s.id === 'summary').lines.map((l) => l.text).join(), all, '새 기간의 숫자');
  d.play(); d.update(20); app.settings.set('period', 'all');
  assert.equal(d.playing, true, '틀던 중이면 이어서 튼다'); assert.equal(d.time, 0);
  // 언어를 바꿀 때는 보던 장면을 지킨다
  d.pause(); d.goto('books'); app.settings.set('lang', 'ko');
  assert.equal(d.timeline.slides[d.index].id, 'books');
});

test('라벨: 좁은 무대의 스토리에는 내 줄의 끝 · 다음 목적지 · 멀리서의 "여기"만 남는다', () => {
  const { app } = make('medium'), { storyLabel } = captionsModule, j = app.journey;
  const show = (label, w, mode = 'story') => storyLabel(label, { mode, size: { w, h: 844 } }, j);
  const other = j.stages.find((s) => s !== j.current && s !== j.next);
  const labels = [[{ kind: 'you' }, true], [{ kind: 'place', names: 'here' }, true], [{ kind: 'stage', stage: j.current }, false], [{ kind: 'stage', stage: j.next }, true], [{ kind: 'stage', stage: other }, false], [{ kind: 'place', names: 'perseus-arm' }, false], [{ kind: 'place' }, false]];
  for (const [label, want] of labels) {
    assert.equal(Boolean(show(label, 390)), want, JSON.stringify(label.kind));
    assert.equal(Boolean(show(label, 1440)), true, '넓은 화면은 그대로'); assert.equal(Boolean(storyLabel(label, { mode: 'story', size: { w: 768, h: 1024 } }, j)), label.stage !== j.current, '세로 태블릿'); assert.equal(Boolean(show(label, 390, 'explore')), true, '탐색은 그대로');
  }
});

test('자막 배치: 아주 낮은 창(브라우저 확대 300~400%)에서도 문장이 위쪽 막대 아래에 있다', () => {
  for (const lang of ['en', 'ko']) {
    const { app, director } = make('huge', lang);
    for (const [w, h] of [[480, 300], [360, 225], [320, 256]]) {
      const safe = { top: 56, right: 30, bottom: 64, left: 4 };
      app.engine = { labels: { safe } };
      const captions = captionsModule.createCaptions(app), overlay = { ctx: fakeCtx(), width: w * 2, height: h * 2, dpr: 2 };
      for (const slide of director.timeline.slides) {
        const lay = captions.layoutOf(slide, overlay), tag = `${lang} ${slide.id} @ ${w}x${h}`;
        const shownLines = lay.lines.filter((l) => l.rows.length && !l.hidden);
        assert.ok(shownLines.length >= 1, tag);
        assert.ok(lay.by >= safe.top * 2 - 1, `${tag}: 문장이 위쪽 막대 밑으로 들어간다 (${Math.round(lay.by / 2)})`);
        assert.ok(lay.by + lay.bh <= (h - safe.bottom) * 2 + 1, `${tag}: 아래로 넘친다`);
      }
    }
  }
});
