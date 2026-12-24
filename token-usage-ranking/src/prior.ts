/**
 * The starting assumption of the percentile: log10(tokens in 30 days) of people who
 * share their coding-agent usage is normally distributed.
 *
 * Basis: public opt-in leaderboards, November 2026 (Tokscale: median about 8.3 billion,
 * spread about 0.8 decades; Viberank: about 12 billion) and an older pooled figure (about
 * 3 billion). The median is known only to about 0.3 decades. These numbers age: look at
 * the boards again every few months and edit them here.
 */
export const PRIOR = {
  /** Mean of log10(tokens): a median of 10^9.7, about 5.0 billion. */
  mu: 9.7,
  /** Standard deviation in decades. */
  sigma: 0.8,
  /** Weight of the assumption, in participants: at 30 participants the data weighs as much. */
  weight: 30,
  /** The band around the estimate moves the mean by this many decades each way. */
  shift: 0.5,
} as const;

/** Below this many participants the assumption is used alone (basis "prior"). */
export const BLEND_FROM = 20;
/** From here on the basis is called "empirical"; in between it is "blend". */
export const EMPIRICAL_FROM = 500;
