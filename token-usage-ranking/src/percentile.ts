/** "You are in the top X %": the starting assumption blended with the data. Pure functions. */
import { roundSig } from "./coarse";
import { BLEND_FROM, EMPIRICAL_FROM, PRIOR } from "./prior";

/**
 * How the participants' totals are distributed: [lowest bucket, participants] per group,
 * ascending. A bucket is a tenth of a decade; every group has at least MIN_GROUP participants.
 */
export type Groups = Array<[bucket: number, count: number]>;

export interface Percentile {
  /** Estimated share of participants who use at least as much, in percent. */
  top: number;
  /** Roughly how far off it can be: low <= top <= high. */
  low: number;
  high: number;
  basis: "prior" | "blend" | "empirical";
  /** Participants behind the estimate. */
  sample: number;
}

/** Bucket of a total. The daily job does the same in SQL (stats.ts). */
export const bucketOf = (tokens: number): number => Math.floor(10 * Math.log10(tokens));

/** Merges neighbouring buckets until every group has `min` participants; a rest joins the last group. */
export function groupBuckets(buckets: Groups, min: number): Groups {
  const groups: Groups = [];
  let open: [number, number] | undefined;
  for (const [bucket, count] of buckets) {
    open = open ? [open[0], open[1] + count] : [bucket, count];
    if (open[1] >= min) {
      groups.push(open);
      open = undefined;
    }
  }
  const last = groups.at(-1);
  if (open && last) last[1] += open[1];
  return groups;
}

/** Complementary error function, relative error below 1.2e-7 (Numerical Recipes, "erfcc"). */
export function erfc(x: number): number {
  const t = 1 / (1 + Math.abs(x) / 2);
  const poly = [0.17087277, -0.82215223, 1.48851587, -1.13520398, 0.27886807, -0.18628806, 0.09678418, 0.37409196, 1.00002368, -1.26551223];
  const tail = t * Math.exp(-x * x + poly.reduce((sum, c) => sum * t + c, 0));
  return x < 0 ? 2 - tail : tail;
}

/** Share of the assumed population that uses more than `tokens`; `shift` moves its median (decades). */
export const priorShare = (tokens: number, shift = 0): number =>
  0.5 * erfc((Math.log10(tokens) - PRIOR.mu - shift) / PRIOR.sigma / Math.SQRT2);

/** Share of participants above `tokens`; those of the same group count half. */
export function dataShare(tokens: number, groups: Groups): number {
  const own = Math.max(0, groups.findLastIndex(([bucket]) => bucket <= bucketOf(tokens)));
  let above = 0;
  let all = 0;
  groups.forEach(([, count], i) => {
    all += count;
    above += i > own ? count : i === own ? count / 2 : 0;
  });
  return all > 0 ? above / all : 0;
}

/** 95 % Wilson interval of a share p measured on n participants. */
export function wilson(p: number, n: number): [low: number, high: number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const centre = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [(centre - half) / (1 + (z * z) / n), (centre + half) / (1 + (z * z) / n)];
}

/**
 * top = (weight * assumed share + n * measured share) / (weight + n), with n = 0 below
 * BLEND_FROM participants. More tokens never give a larger "top".
 */
export function estimate(tokens: number, groups: Groups): Percentile {
  const sample = groups.reduce((sum, [, count]) => sum + count, 0);
  const n = sample < BLEND_FROM ? 0 : sample;
  const measured = dataShare(tokens, groups);
  const [low, high] = wilson(measured, n);
  const percent = (assumed: number, data: number): number =>
    Math.max(0.01, roundSig((100 * (PRIOR.weight * assumed + n * data)) / (PRIOR.weight + n)));
  return {
    top: percent(priorShare(tokens), measured),
    low: percent(priorShare(tokens, -PRIOR.shift), low),
    high: percent(priorShare(tokens, PRIOR.shift), high),
    basis: n === 0 ? "prior" : n < EMPIRICAL_FROM ? "blend" : "empirical",
    sample,
  };
}
