import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel, tokensOf, daysBetween, daysInMonth } from '../src/model.js';

const load = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const raw = (p) => Object.values(p.days).flatMap((a) => Object.values(a).flat());

for (const name of ['tiny', 'small', 'medium', 'huge']) {
  test(`${name}: 합계가 어느 방향으로 더해도 같다`, () => {
    const p = load(`../fixtures/${name}.json`), m = buildModel(p);
    const expected = raw(p).reduce((n, x) => n + tokensOf(x), 0);
    assert.equal(m.totals.total, expected);
    assert.equal(m.months.reduce((n, x) => n + x.total, 0), expected);
    assert.equal(m.days.reduce((n, x) => n + x.total, 0), expected);
    assert.equal(m.agents.reduce((n, x) => n + x.total, 0), expected);
    assert.equal(m.models.reduce((n, x) => n + x.total, 0), expected);
    assert.equal(m.days.at(-1).cumulativeEnd, expected);
    for (const mo of m.months) {
      assert.equal(Object.values(mo.byAgent).reduce((n, x) => n + x.total, 0), mo.total);
      assert.equal(mo.models.reduce((n, x) => n + x.total, 0), mo.total);
      assert.equal(mo.cumulativeEnd - mo.cumulativeStart, mo.total);
    }
    assert.ok(Math.abs(m.totals.cost - raw(p).reduce((n, x) => n + x.c, 0)) < 1e-6 * Math.max(1, m.totals.cost));
    for (let i = 1; i < m.months.length; i++) assert.equal(m.months[i].cumulativeStart, m.months[i - 1].cumulativeEnd);
  });
}

test('빈 달을 채우고, 이번 달과 불완전한 달을 표시한다', () => {
  const m = buildModel({ today: '2026-12-23', claudeCompleteFrom: '2026-11-23', days: {
    '2026-08-30': { a: [{ m: 'x', i: 1, o: 2, w: 3, r: 4, c: 0.5 }] },
    '2026-08-31': { a: [{ m: 'x', i: 10, o: 0, w: 0, r: 0, c: 0 }] },
    '2026-09-01': { b: [{ m: 'y', i: 5, o: 0, w: 0, r: 0, c: 0, x: 7 }] },
    '2026-11-10': { a: [{ m: 'x', i: 100, o: 0, w: 0, r: 0, c: 0 }], b: [{ m: 'x', i: 1, o: 0, w: 0, r: 0, c: 0 }] },
  } });
  assert.deepEqual(m.months.map((x) => x.key), ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepEqual(m.months.map((x) => x.total), [20, 12, 0, 101, 0]);
  assert.deepEqual(m.months.map((x) => x.incomplete), [true, true, true, true, false]); // 온전한 기록이 11월 23일부터라 11월도 하한이다
  assert.deepEqual(m.months.map((x) => x.partial), [false, false, false, false, true]);
  assert.equal(m.months[2].cumulativeStart, 32); assert.equal(m.months[4].cumulativeEnd, 133);
  assert.deepEqual(m.records.longestStreak, { start: '2026-08-30', end: '2026-09-01', days: 3 });
  assert.equal(m.records.currentStreak, null);
  assert.equal(m.records.busiestDay.date, '2026-11-10');
  assert.equal(m.records.distinctModels, 2); assert.equal(m.models.length, 3);
  assert.equal(m.dateReached(1), '2026-08-30'); assert.equal(m.dateReached(10), '2026-08-30'); assert.equal(m.dateReached(11), '2026-08-31');
  assert.equal(m.dateReached(133), '2026-11-10'); assert.equal(m.dateReached(134), null);
  assert.equal(m.cumulativeOn('2026-08-29'), 0); assert.equal(m.cumulativeOn('2026-10-15'), 32); assert.equal(m.cumulativeOn('2027-01-01'), 133);
  assert.equal(m.spanDays, 73); assert.equal(m.activeDays, 4);
});

test('오늘 또는 어제까지 이어지면 현재 연속 사용으로 본다', () => {
  const d = (date) => ({ [date]: { a: [{ m: 'x', i: 1, o: 0, w: 0, r: 0, c: 0 }] } });
  assert.equal(buildModel({ today: '2026-03-01', days: { ...d('2026-02-27'), ...d('2026-02-28') } }).records.currentStreak.days, 2);
  assert.equal(buildModel({ today: '2026-03-02', days: { ...d('2026-02-27'), ...d('2026-02-28') } }).records.currentStreak, null);
  assert.equal(daysBetween('2024-02-28', '2024-03-01'), 2); assert.equal(daysInMonth('2024-02'), 29); assert.equal(daysInMonth('2026-12'), 31);
});

test('기록이 없으면 빈 모델', () => {
  const m = buildModel({ today: '2026-12-23', days: {} });
  assert.equal(m.totals.total, 0); assert.deepEqual(m.months, []); assert.equal(m.records.busiestDay, null); assert.equal(m.dateReached(1), null);
});
