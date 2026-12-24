import { describe, expect, it } from "vitest";
import { coarseCount, roundSig } from "../src/coarse";
import { bucketOf, erfc, estimate, groupBuckets, priorShare, wilson, type Groups } from "../src/percentile";

/** What the daily job makes of these totals. */
function groupsOf(totals: number[]): Groups {
  const counts = new Map<number, number>();
  for (const total of totals) counts.set(bucketOf(total), (counts.get(bucketOf(total)) ?? 0) + 1);
  return groupBuckets([...counts].sort((a, b) => a[0] - b[0]), 5);
}

describe("building blocks", () => {
  it("erfc matches reference values", () => {
    const reference: Array<[number, number]> = [
      [0, 1], [0.5, 0.479500122186953], [1, 0.157299207050285], [2, 0.00467773498104727],
      [2.5, 0.000406952017444959], [3, 0.0000220904969985854], [5, 1.53745979442803e-12],
    ];
    for (const [x, expected] of reference) expect(Math.abs(erfc(x) / expected - 1)).toBeLessThan(1.2e-7);
    expect(erfc(-1)).toBeCloseTo(2 - 0.157299207050285, 6);
  });

  it("merges buckets into groups of at least 5", () => {
    expect(groupBuckets([[30, 2], [40, 1], [50, 2], [60, 1], [70, 5], [90, 1]], 5)).toEqual([[30, 5], [60, 7]]);
    expect(groupBuckets([[30, 4]], 5)).toEqual([]);
  });

  it("wilson gives the usual 95 % interval", () => {
    const [low, high] = wilson(0.5, 100);
    expect([low, high]).toEqual([expect.closeTo(0.4038, 4), expect.closeTo(0.5962, 4)]);
    expect(wilson(0, 0)).toEqual([0, 1]);
  });

  it("rounds shared numbers", () => {
    expect([0, 1234, 0.12345].map(roundSig)).toEqual([0, 1200, 0.12]);
    expect([0, 4, 7, 99, 128, 1999].map(coarseCount)).toEqual([0, 0, 5, 95, 120, 1900]);
  });
});

describe("estimate", () => {
  it("starts with the assumption alone", () => {
    expect(estimate(10 ** 9.7, [])).toEqual({ top: 50, low: 27, high: 73, basis: "prior", sample: 0 });
    expect(estimate(10 ** 10.5, []).top).toBe(16); // one standard deviation above the median
    // 19 participants change nothing.
    expect(estimate(10 ** 10.5, groupsOf(Array(19).fill(1e6)))).toMatchObject({ top: 16, basis: "prior", sample: 19 });
  });

  it("blends by weight", () => {
    // 30 participants, 20 of them below: half of the weight each.
    const groups = groupsOf([...Array(20).fill(1e8), ...Array(10).fill(1e11)]);
    const measured = 10 / 30 / 2; // the caller's own group counts half
    const expected = Math.round(100 * (0.5 * priorShare(1e11) + 0.5 * measured));
    expect(estimate(1e11, groups)).toMatchObject({ top: expected, basis: "blend", sample: 30 });
  });

  it("follows the data when there is a lot of it", () => {
    const totals = Array.from({ length: 5000 }, (_, i) => 10 ** (6 + (2 * i) / 5000)); // evenly from 10^6 to 10^8
    const result = estimate(10 ** 7.05, groupsOf(totals));
    expect(result.basis).toBe("empirical");
    expect(Math.abs(result.top - 47.5)).toBeLessThan(1);
    expect(result.high - result.low).toBeLessThan(5);
  });

  it("never ranks more tokens lower, and keeps top inside the band", () => {
    for (const size of [0, 25, 700, 2000]) {
      const groups = groupsOf(Array.from({ length: size }, (_, i) => 10 ** (7 + ((i * 7919) % size) / size * 4)));
      let previous = 100;
      for (let e = 0; e <= 16.5; e += 0.05) {
        const { top, low, high } = estimate(Math.ceil(10 ** e), groups);
        expect(top).toBeLessThanOrEqual(previous);
        expect(low).toBeLessThanOrEqual(top);
        expect(high).toBeGreaterThanOrEqual(top);
        expect(low).toBeGreaterThanOrEqual(0.01);
        expect(high).toBeLessThanOrEqual(100);
        previous = top;
      }
    }
  });
});
