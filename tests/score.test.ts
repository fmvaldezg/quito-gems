import { describe, expect, it } from 'vitest';
import type { GemId } from '../src/config';
import { emptyRaw, makeParishes, type Parish, type Raw } from '../src/measure';
import { points, rank } from '../src/score';
import { fc, parishFeature, square } from './fixtures';

describe('points', () => {
  it('is the share of the others beaten', () => {
    expect(points([1, 2, 3, 4])).toEqual([0, 100 / 3, 200 / 3, 100]);
  });

  it('counts ties as half', () => {
    // 5 beats the 1 and ties the other 5: (1 + 0.5) / 2.
    expect(points([5, 5, 1])).toEqual([75, 75, 0]);
  });

  it('always gives 0 to a value of 0', () => {
    expect(points([0, 0, 3])).toEqual([0, 0, 100]);
    expect(points([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('leaves missing values out of the comparison', () => {
    // Without the nulls, 1 and 3 are compared only with each other.
    expect(points([null, 1, 3, null])).toEqual([null, 0, 100, null]);
    expect(points([null, null])).toEqual([null, null]);
  });

  it('never returns NaN', () => {
    expect(points([NaN, 2])).toEqual([0, 100]);
    expect(points([7])).toEqual([100]);
    expect(points([])).toEqual([]);
  });
});

function parish(name: string, raw: Partial<Raw>, km2 = 1, pop = 10_000): Parish {
  const [p] = makeParishes(fc([parishFeature(name, square(0, 0, 0.01), pop, km2 * 100)]));
  p.raw = { ...emptyRaw(), ...raw };
  return p;
}

const GEMS: GemId[] = ['space', 'bike'];

describe('rank', () => {
  const a = parish('A', { parkHa: 30, bikeKm: 1 });
  const b = parish('B', { parkHa: 20, bikeKm: 3 });
  const c = parish('C', { parkHa: 10, bikeKm: 2 });

  it('averages the points by weight', () => {
    const { order } = rank([a, b, c], GEMS, { space: 3, bike: 1 }, 'area');
    // space points: A 100, B 50, C 0. bike points: A 0, B 100, C 50.
    expect(order.map((x) => x.parish.name)).toEqual(['A', 'B', 'C']);
    expect(order[0].score).toBe(75);
    expect(order[1].score).toBe(62.5);
    expect(order[2].score).toBe(12.5);
  });

  it('ignores gems set to 0', () => {
    const { order } = rank([a, b, c], GEMS, { space: 0, bike: 2 }, 'area');
    expect(order.map((x) => x.parish.name)).toEqual(['B', 'C', 'A']);
    expect(order[0].score).toBe(100);
  });

  it('returns no ranking when every slider is off', () => {
    const r = rank([a, b, c], GEMS, { space: 0, bike: 0 }, 'area');
    expect(r.order).toEqual([]);
    expect(r.all.every((x) => x.score === null)).toBe(true);
    expect(rank([a, b, c], GEMS, {}, 'area').order).toEqual([]);
  });

  it('averages only the gems with data, and leaves out a parish with none', () => {
    const n = 60; // enough street photo points (LEAFY_MIN_PARISH is 50)
    const p1 = parish('P1', { parkHa: 30, leafySum: 10 * n, leafyN: n });
    const p2 = parish('P2', { parkHa: 20, leafySum: 20 * n, leafyN: n });
    const p3 = parish('P3', { parkHa: 10, leafySum: 0, leafyN: 3 }); // too few photos
    const r = rank([p1, p2, p3], ['space', 'leafy'], { space: 1, leafy: 1 }, 'area');
    const by = (name: string) => r.all.find((x) => x.parish.name === name)!;
    expect(by('P3').points.leafy).toBeNull();
    // P3 scores on park space alone: 0 points of 0.
    expect(by('P3').score).toBe(0);
    // P1 and P2 are compared on leafy streets only with each other.
    expect(by('P2').points.leafy).toBe(100);
    expect(by('P1').points.leafy).toBe(0);
    const only = rank([p1, p2, p3], ['space', 'leafy'], { space: 0, leafy: 1 }, 'area');
    expect(only.order.map((x) => x.parish.name)).toEqual(['P2', 'P1']);
    expect(only.all.find((x) => x.parish.name === 'P3')!.score).toBeNull();
  });

  it('orders equal scores by name', () => {
    const z = parish('Zámbiza', { parkHa: 5 });
    const y = parish('Yaruquí', { parkHa: 5 });
    const { order } = rank([z, y], ['space'], { space: 1 }, 'area');
    expect(order.map((x) => x.parish.name)).toEqual(['Yaruquí', 'Zámbiza']);
  });

  it('does not reward size: a big parish with more parks but less per km² loses', () => {
    const big = parish('Big', { parkHa: 100 }, 50);
    const small = parish('Small', { parkHa: 10 }, 1);
    const { order } = rank([big, small], ['space'], { space: 1 }, 'area');
    expect(order[0].parish.name).toBe('Small');
  });

  it('can rank by residents instead', () => {
    const crowded = parish('Crowded', { parkHa: 10 }, 1, 100_000);
    const quiet = parish('Quiet', { parkHa: 5 }, 1, 1_000);
    expect(rank([crowded, quiet], ['space'], { space: 1 }, 'area').order[0].parish.name).toBe('Crowded');
    expect(rank([crowded, quiet], ['space'], { space: 1 }, 'people').order[0].parish.name).toBe('Quiet');
  });

  it('keeps every parish in `all`, in input order, with points per gem', () => {
    const r = rank([a, b, c], GEMS, { space: 1, bike: 1 }, 'area');
    expect(r.all.map((x) => x.parish.name)).toEqual(['A', 'B', 'C']);
    expect(r.all[0].points).toEqual({ space: 100, bike: 0 });
  });
});
