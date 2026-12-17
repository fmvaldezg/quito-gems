// Numbers + weights -> ranking. Pure functions: no DOM, map or network code.

import type { Basis, GemId, Weights } from './config';
import { value, type Parish } from './measure';

/**
 * 0..100 points for each value: the share of the others it beats, with ties counting half.
 * A value of 0 (or less) always gets 0 points.
 */
export function points(raw: number[]): number[] {
  // Anything that is not a finite positive number (NaN, Infinity, negatives) counts as 0.
  const values = raw.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const n = values.length;
  // Sorted copy + binary search: O(n log n), so it stays fast for thousands of hexagons.
  const sorted = [...values].sort((a, b) => a - b);
  return values.map((x) => {
    if (x === 0) return 0;
    if (n < 2) return 100;
    const below = firstIndex(sorted, (y) => y >= x);
    const same = firstIndex(sorted, (y) => y > x) - below;
    return (100 * (below + (same - 1) / 2)) / (n - 1);
  });
}

/** Index of the first element of a sorted array for which `test` is true (or the length). */
function firstIndex(sorted: number[], test: (y: number) => boolean): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (test(sorted[mid])) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export interface Scored {
  parish: Parish;
  /** Points per gem, 0..100. */
  points: Record<GemId, number>;
  /** Weighted average of the points, or null when every weight is 0. */
  score: number | null;
}

export interface Ranking {
  /** One entry per parish, in input order. */
  all: Scored[];
  /** Best first. Empty when every weight is 0. */
  order: Scored[];
}

export function rank(parishes: Parish[], gems: GemId[], weights: Weights, basis: Basis): Ranking {
  const total = gems.reduce((s, g) => s + (weights[g] || 0), 0);
  const byGem = new Map(gems.map((g) => [g, points(parishes.map((p) => value(p, g, basis)))]));
  const all: Scored[] = parishes.map((parish, i) => {
    const pts = Object.fromEntries(gems.map((g) => [g, byGem.get(g)![i]])) as Record<GemId, number>;
    const score = total ? gems.reduce((s, g) => s + (weights[g] || 0) * pts[g], 0) / total : null;
    return { parish, points: pts, score };
  });
  const order = total
    ? [...all].sort((a, b) => b.score! - a.score! || a.parish.name.localeCompare(b.parish.name))
    : [];
  return { all, order };
}
