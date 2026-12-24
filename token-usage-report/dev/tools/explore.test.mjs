// 탐색 · 레일의 순수 계산 검사: 레일 위의 자리, 표시 찾기, 배율을 사람 말로, "어디로 갈까" 목록. 화면은 tools/contract.mjs · smoke.mjs 가 본다.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n } from './i18n-gen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let journeyOf, rail, scale, PACES, VIEW_MIN, VIEW_MAX, frameLog, FACTS, LANGS;

before(async () => {
  generateI18n(root); // rail.js 가 dom · journey 를, journey 가 data 를 들여온다. i18n 표는 LANGS 검사에 쓴다.
  const [{ makeJourney, ...j }, { buildModel }] = await Promise.all([import('../src/journey.js'), import('../src/model.js')]);
  ({ VIEW_MIN, VIEW_MAX, frameLog } = j);
  rail = await import('../src/ui/rail.js');
  scale = await import('../src/ui/explore.scale.js');
  ({ PACES } = await import('../src/data/paces.js'));
  ({ FACTS } = await import('../src/data/facts.js'));
  ({ LANGS } = await import('../src/i18n.js'));
  journeyOf = (name) => makeJourney(buildModel(JSON.parse(readFileSync(join(root, 'fixtures', `${name}.json`), 'utf8')), {}), { locale: 'en-US' });
});

test('rail: view.log 와 레일 위의 자리가 서로 맞는다 (위 = 멀리)', () => {
  assert.equal(rail.railIndex(VIEW_MAX), 0);
  assert.equal(rail.railIndex(VIEW_MIN), rail.RAIL_STEPS);
  assert.equal(rail.railIndex(VIEW_MAX + 5), 0, '범위를 넘으면 끝에 붙는다');
  assert.equal(rail.railIndex(VIEW_MIN - 5), rail.RAIL_STEPS);
  assert.equal(rail.railLog(0), VIEW_MAX);
  assert.equal(rail.railLog(1), VIEW_MIN);
  assert.equal(rail.railLog(-1), VIEW_MAX);
  for (const log of [0, 3.25, 7.2, 12, 20.5, 26]) {
    const back = rail.railLog(rail.railIndex(log) / rail.RAIL_STEPS);
    assert.ok(Math.abs(back - log) <= (VIEW_MAX - VIEW_MIN) / rail.RAIL_STEPS, `${log} → ${back}`);
  }
  assert.ok(rail.railIndex(3) > rail.railIndex(4), '멀수록 위(작은 번호)');
});

test('rail: 표시는 단계와 고리 전부, 가까운 것부터, 화면에 알맞게 들어오는 배율에 놓인다', () => {
  const j = journeyOf('medium');
  const marks = rail.buildMarks(j);
  assert.equal(marks.length, j.stages.length + j.rings.length);
  assert.equal(marks.filter((m) => m.kind === 'ring').length, j.rings.length);
  for (let i = 1; i < marks.length; i++) assert.ok(marks[i].at >= marks[i - 1].at, '가까운 것부터');
  for (const m of marks) {
    assert.equal(m.at, frameLog(m.ref.log));
    assert.equal(m.index, rail.railIndex(m.at));
    assert.ok(m.index >= 0 && m.index <= rail.RAIL_STEPS);
  }
  // 닿은 단계는 언제나 앞쪽에 모여 있다 (레일이 앞에서부터 reached 개를 켠다)
  const stages = marks.filter((m) => m.kind === 'stage');
  const reached = stages.filter((m) => m.ref.reached).length;
  assert.ok(reached > 0 && reached < stages.length);
  assert.ok(stages.slice(0, reached).every((m) => m.ref.reached) && stages.slice(reached).every((m) => !m.ref.reached));
});

test('rail: nearestMark 와 countPassed', () => {
  const j = journeyOf('medium');
  const stages = rail.buildMarks(j).filter((m) => m.kind === 'stage');
  const moon = stages.find((m) => m.id === 'moon');
  assert.equal(rail.nearestMark(stages, moon.at + 0.01, 0.1), moon);
  assert.equal(rail.nearestMark(stages, moon.at + 0.3, 0.05), null, '허용 범위 밖이면 없다');
  assert.equal(rail.nearestMark(stages, -99, Infinity), stages[0]);
  assert.equal(rail.nearestMark(stages, 99, Infinity), stages.at(-1));
  assert.equal(rail.nearestMark([], 3, Infinity), null);

  assert.equal(rail.countPassed(stages, VIEW_MIN - 1), 0);
  assert.equal(rail.countPassed(stages, VIEW_MAX + 1), stages.length);
  const k = stages.indexOf(moon);
  assert.equal(rail.countPassed(stages, moon.at), k + 1, '정확히 그 자리면 지나친 것으로 센다');
  assert.equal(rail.countPassed(stages, moon.at - 0.001), k);
  // 어디서 시작하든 같은 답 (앞뒤로 움직이며 찾는다)
  for (const from of [0, 3, k, stages.length, 999, -5]) assert.equal(rail.countPassed(stages, moon.at, from), k + 1);
});

test('paces: 속도마다 값과 출처가 있고, 빛은 facts 의 값이다', () => {
  for (const [name, p] of Object.entries(PACES)) {
    assert.ok(p.value > 0, name);
    assert.ok(typeof p.source === 'string' && p.source.length > 10, `${name} 출처`);
  }
  assert.equal(PACES.light.value, FACTS.speedOfLight.value);
  assert.ok(PACES.walk.value < PACES.drive.value && PACES.drive.value < PACES.fly.value && PACES.fly.value < PACES.light.value);
});

test('scale: 거리에 맞는 탈것을 고르고 시간은 거리 ÷ 속도다', () => {
  const kinds = [[0.3, 'arm'], [0.79, 'arm'], [1, 'steps'], [5, 'steps'], [7, 'walk'], [800, 'walk'], [25000, 'drive'], [5e6, 'fly'], [3.844e8, 'light'], [9.46e15, 'light'], [4.4e26, 'light']];
  for (const [m, kind] of kinds) assert.equal(scale.paceFor(m).kind, kind, `${m} m`);
  assert.equal(scale.paceFor(0.3).seconds, 0);
  assert.ok(Math.abs(scale.paceFor(1400).seconds - 1000) < 1e-6, '1.4 km 는 걸어서 1000 초');
  assert.ok(Math.abs(scale.paceFor(100000).seconds - 3600) < 1e-6, '100 km 는 차로 한 시간');
  assert.ok(Math.abs(scale.paceFor(3.844e8).seconds - 1.2822) < 0.001, '달까지 빛으로 1.28 초');
  // 경계에서 시간이 터무니없이 길어지지 않는다 (걸어서 하루를 넘기지 않는다 등)
  assert.ok(scale.paceFor(scale.PACE_LIMITS.walk * 0.999).seconds < 3600 * 1.01);
  assert.ok(scale.paceFor(scale.PACE_LIMITS.drive * 0.999).seconds < 3600 * 10.01);
  assert.ok(scale.paceFor(scale.PACE_LIMITS.fly * 0.999).seconds < 86400 * 2);
  // 같은 객체에 채워 준다 (화면 쪽에서 새로 만들지 않게)
  const out = { kind: '', seconds: 0 };
  assert.equal(scale.paceFor(800, out), out);
  // "약 …" 이라고 말할 시간: 단위 하나, 유효숫자 두 자리
  assert.deepEqual(scale.aboutDuration(454), { unit: 'minute', value: 7.6 });
  assert.deepEqual(scale.aboutDuration(59), { unit: 'second', value: 59 });
  assert.deepEqual(scale.aboutDuration(0.1399), { unit: 'second', value: 0.14 });
  assert.deepEqual(scale.aboutDuration(3600 * 26.4), { unit: 'day', value: 1.1 });
  assert.deepEqual(scale.aboutDuration(31557600 * 29837.6), { unit: 'year', value: 30000 });
  assert.deepEqual(scale.aboutDuration(31557600 * 46.5e9), { unit: 'year', value: 47e9 });
  assert.equal(scale.roundTo2(0), 0);
  for (const n of [0.0123, 1, 9.96, 123456]) assert.ok(Math.abs(scale.roundTo2(n) / n - 1) <= 0.05, `${n}`);
});

test('scale: 보기 반경을 내 줄과 견준다', () => {
  assert.deepEqual(scale.ratioFor(100, 0), { kind: 'none', n: 0 });
  assert.deepEqual(scale.ratioFor(100, -Infinity), { kind: 'none', n: 0 });
  assert.equal(scale.ratioFor(100, 100).kind, 'here');
  assert.equal(scale.ratioFor(100, 51).kind, 'here');
  assert.equal(scale.ratioFor(100, 101).kind, 'edge', '줄 끝이 반경 밖이면 "안에 있다"고 하지 않는다');
  assert.equal(scale.ratioFor(100, 149).kind, 'edge');
  assert.equal(scale.ratioFor(100, 150).kind, 'past');
  const past = scale.ratioFor(10, 1000);
  assert.equal(past.kind, 'past'); assert.equal(past.n, 100);
  const times = scale.ratioFor(1000, 10);
  assert.equal(times.kind, 'times'); assert.equal(times.n, 100);
  assert.equal(scale.ratioFor(1e9, 10).kind, 'speck');
  // 내 줄 끝을 화면에 알맞게 맞춘 배율(journey.viewLog)에서는 "이 화면 안에서 끝난다"
  for (const name of ['tiny', 'small', 'medium', 'huge']) {
    const j = journeyOf(name);
    assert.equal(scale.ratioFor(10 ** j.viewLog, j.reach.m).kind, 'here', name);
  }
});

test('scale: 가까운 단계 · 라벨로 가는 배율', () => {
  const j = journeyOf('medium');
  // 보기 반경이 단계의 거리와 같으면 그 단계 "쯤"이다
  for (const s of j.stages) assert.deepEqual(scale.stageRelation(j.stages, s.log), { kind: 'about', index: j.stages.indexOf(s) }, s.id);
  // 어떤 배율에서든 한 말이 참이다: 'about' 은 ±ABOUT 안, 'past' 는 반경 안에 든 가장 먼 단계, 'short' 는 첫 단계도 밖
  for (let log = VIEW_MIN; log <= VIEW_MAX; log += 0.013) {
    const r = scale.stageRelation(j.stages, log), s = j.stages[r.index];
    if (r.kind === 'about') assert.ok(Math.abs(s.log - log) <= scale.ABOUT, `about ${log}`);
    else if (r.kind === 'past') { assert.ok(s.log < log - scale.ABOUT, `past ${log}`); const next = j.stages[r.index + 1]; assert.ok(!next || next.log > log + scale.ABOUT, `past, 다음 단계 ${log}`); }
    else { assert.equal(r.kind, 'short'); assert.equal(r.index, 0); assert.ok(j.stages[0].log > log + scale.ABOUT, `short ${log}`); }
  }
  assert.equal(scale.stageRelation(j.stages, VIEW_MIN).kind, 'short', '책상 끝(1 m)보다 가까이 들어간 화면');
  assert.deepEqual(scale.stageRelation(j.stages, VIEW_MAX), { kind: 'about', index: j.stages.length - 1 });
  // 내 줄 끝에 맞춘 화면(지구 한 바퀴쯤의 반경)은 반경이 가장 가까운 단계를 말한다: 눈금이 가까운 단계(정지 궤도)가 아니다
  assert.equal(j.stages[scale.stageRelation(j.stages, j.viewLog).index].id, 'earth-circumference');
  assert.deepEqual(scale.stageRelation([], 3), { kind: 'none', index: -1 });
  // 같은 객체에 채워 준다
  const rel = { kind: '', index: -1 };
  assert.equal(scale.stageRelation(j.stages, 5, rel), rel);

  assert.equal(scale.viewLogFor({ id: 'reach:you' }, null, j), j.viewLog);
  assert.equal(scale.viewLogFor({ id: 'reach:stage:moon' }, null, j), frameLog(j.stage('moon').log));
  assert.equal(scale.viewLogFor({ id: `reach:ring:${j.rings[0].id}` }, null, j), frameLog(j.rings[0].log));
  assert.equal(scale.viewLogFor({ id: 'reach:stage:no-such' }, null, j), null);
  // 그 밖의 라벨: 원점에서 라벨까지의 거리(레이어 단위 → m)가 알맞게 들어오는 배율
  assert.ok(Math.abs(scale.viewLogFor({ id: 'x', pos: [3, 0, 4] }, 3, j) - frameLog(Math.log10(5000))) < 1e-9);
  assert.equal(scale.viewLogFor({ id: 'x', pos: [0, 0, 0] }, 3, j), null, '원점의 라벨은 갈 곳이 없다');
  assert.equal(scale.viewLogFor({ id: 'x', pos: [1, 0, 0] }, null, j), null, '레이어 단위를 모르면 모른다');
  assert.equal(scale.viewLogFor({ id: 'x', pos: [1e30, 0, 0] }, 3, j), VIEW_MAX, '범위를 넘으면 끝에 붙는다');
  const empty = journeyOf('tiny'); empty.reach.m = 0;
  assert.equal(scale.viewLogFor({ id: 'reach:you' }, null, empty), null);
});

test('scale: "어디로 갈까" 목록은 단계 · 고리 · 내 줄 끝을 가까운 것부터, 묶음마다 이어서 낸다', () => {
  for (const name of ['tiny', 'small', 'medium', 'huge']) {
    const j = journeyOf(name);
    const rows = scale.jumpRows(j);
    assert.equal(rows.length, j.stages.length + j.rings.length + 1, name);
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].m >= rows[i - 1].m, `${name}: 거리순`);
    assert.equal(rows.filter((r) => r.kind === 'you').length, 1);
    assert.ok(rows.every((r) => typeof r.group === 'string' && r.group.length > 0), `${name}: 모든 줄에 묶음이 있다`);
    // 같은 묶음은 한 덩어리로 이어진다 (목록의 소제목이 되풀이되지 않는다)
    const seen = new Set(); let last = null;
    for (const r of rows) { if (r.group !== last) { assert.ok(!seen.has(r.group), `${name}: ${r.group} 이 두 번 나온다`); seen.add(r.group); last = r.group; } }
    // 내 줄 끝 바로 앞까지는 닿은 단계, 그 뒤는 닿지 않은 단계
    const at = rows.findIndex((r) => r.kind === 'you');
    assert.ok(rows.slice(0, at).filter((r) => r.kind === 'stage').every((r) => r.ref.reached));
    assert.ok(rows.slice(at + 1).filter((r) => r.kind === 'stage').every((r) => !r.ref.reached));
  }
  const none = journeyOf('tiny'); none.reach.m = 0;
  assert.equal(scale.jumpRows(none).some((r) => r.kind === 'you'), false, '기록이 없으면 내 줄 끝도 없다');
});

test('i18n: 탐색 · 레일 · 설정이 쓰는 묶음 · 종류 이름이 영어와 한국어에 모두 있다', async () => {
  const { LADDER } = await import('../src/data/ladder.js');
  const en = LANGS.find((l) => l.code === 'en').table, ko = LANGS.find((l) => l.code === 'ko').table;
  for (const group of new Set(LADDER.map((s) => s.group))) for (const table of [en, ko]) assert.ok(table[`explore.group.${group}`], `explore.group.${group}`);
  for (const kind of ['place', 'stage', 'story', 'you']) for (const table of [en, ko]) assert.ok(table[`explore.kind.${kind}`], `explore.kind.${kind}`);
  for (const kind of ['arm', 'steps', 'walk', 'drive', 'fly', 'light']) for (const table of [en, ko]) assert.ok(table[`explore.pace.${kind}`], `explore.pace.${kind}`);
  for (const kind of ['past', 'edge', 'here', 'times', 'speck']) for (const table of [en, ko]) assert.ok(table[`explore.ratio.${kind}`], `explore.ratio.${kind}`);
  // 보기 반경을 단계와 견준 말: 아래 줄(explore) · 레일의 이름표와 낭독용 문장
  for (const key of ['explore.near', 'explore.nearPast', 'explore.nearShort', 'rail.near.about', 'rail.near.past', 'rail.near.short', 'rail.value.about', 'rail.value.past', 'rail.value.short']) {
    for (const table of [en, ko]) assert.ok(String(table[key]).includes('{stage}'), key);
  }
  assert.equal(LANGS.length, 14, '설정의 언어 목록은 14개 언어');
  assert.ok(LANGS.every((l) => l.name && l.code));
});
