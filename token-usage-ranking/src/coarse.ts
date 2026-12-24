/** Everything that is shared between participants is rounded: exact sums would show what one of them added. */

/** Two significant digits. */
export const roundSig = (value: number): number => Number(value.toPrecision(2));

/** Counts are rounded down ("at least"): to a multiple of 5 below 100, to two digits from 100 on. */
export function coarseCount(n: number): number {
  const step = n < 100 ? 5 : 10 ** (String(n).length - 2);
  return Math.floor(n / step) * step;
}
