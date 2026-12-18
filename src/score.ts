// Numbers + weights -> ranking. Pure functions: no DOM, map or network code.

import type { Basis, GemId, Weights } from './config';
import { value, type Parish } from './measure';

/**
 * 0..100 points for each value: the share of the others it beats, with ties counting half.
 * A value of 0 (or less) always gets 0 points. A null value means no data: it gets null and is
 * left out of the comparison.
 */
export function points(raw: (number | null)[]): (number | null)[] {
  // Anything else that is not a finite positive number (NaN, Infinity, negatives) counts as 0.
  const values = raw.map((x) => (x == null ? null : Number.isFinite(x) && x > 0 ? x : 0));
  const known = values.filter((x): x is number => x != null);
  const n = known.length;
  // Sorted copy + binary search: O(n log n), so it stays fast for thousands of hexagons.
  const sorted = [...known].sort((a, b) => a - b);
  return values.map((x) => {
    if (x == null) return null;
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

/** Points per gem, 0..100, or null where the gem has no data. */
export type Points = Record<GemId, number | null>;

/**
 * Weighted average of the points of the gems with data. Null when every weight is 0, or when
 * no weighted gem has data.
 */
export function weightedScore(gems: GemId[], weights: Weights, pts: Points): number | null {
  let sum = 0;
  let total = 0;
  for (const g of gems) {
    const w = weights[g] || 0;
    const p = pts[g];
    if (!w || p == null) continue;
    sum += w * p;
    total += w;
  }
  return total ? sum / total : null;
}

/** Points per gem for a list of things, given each one's value per gem. */
export function pointsByGem<T>(items: T[], gems: GemId[], val: (x: T, g: GemId) => number | null): Points[] {
  const byGem = new Map(gems.map((g) => [g, points(items.map((x) => val(x, g)))]));
  return items.map((_, i) => Object.fromEntries(gems.map((g) => [g, byGem.get(g)![i]])) as Points);
}

export interface Scored {
  parish: Parish;
  points: Points;
  /** Weighted average of the points with data, or null when every weight is 0 (or no weighted gem has data). */
  score: number | null;
}

export interface Ranking {
  /** One entry per parish, in input order. */
  all: Scored[];
  /** Best first, only those with a score. Empty when every weight is 0. */
  order: Scored[];
}

export function rank(parishes: Parish[], gems: GemId[], weights: Weights, basis: Basis): Ranking {
  const pts = pointsByGem(parishes, gems, (p, g) => value(p, g, basis));
  const all: Scored[] = parishes.map((parish, i) => ({ parish, points: pts[i], score: weightedScore(gems, weights, pts[i]) }));
  const order = all
    .filter((x) => x.score != null)
    .sort((a, b) => b.score! - a.score! || a.parish.name.localeCompare(b.parish.name));
  return { all, order };
}
