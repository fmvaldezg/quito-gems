import { describe, expect, it } from 'vitest';
import {
  bbox,
  dist,
  gridInside,
  inside,
  inRing,
  linePieces,
  segmentPieces,
  unionBox,
  type Geometry,
  type Point,
} from '../src/geo';
import { square } from './fixtures';

describe('dist', () => {
  it('measures north-south distance in metres', () => {
    expect(dist([-78.5, -0.2], [-78.5, -0.19])).toBeCloseTo(1105.74, 1);
  });
  it('shrinks east-west distance by the cosine of the latitude', () => {
    expect(dist([0, 0], [0.01, 0])).toBeCloseTo(1113.2, 1);
    expect(dist([0, 60], [0.01, 60])).toBeCloseTo(556.6, 1);
  });
  it('is zero for the same point', () => {
    expect(dist([-78.5, -0.2], [-78.5, -0.2])).toBe(0);
  });
});

describe('point in polygon', () => {
  const sq = square(0, 0, 10);
  it('finds points inside and outside a ring', () => {
    const ring = (sq as Extract<Geometry, { type: 'Polygon' }>).coordinates[0];
    expect(inRing([5, 5], ring)).toBe(true);
    expect(inRing([15, 5], ring)).toBe(false);
    expect(inRing([5, -1], ring)).toBe(false);
  });

  it('excludes holes', () => {
    const donut: Geometry = {
      type: 'Polygon',
      coordinates: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
        [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
      ],
    };
    expect(inside([5, 5], donut)).toBe(false);
    expect(inside([2, 2], donut)).toBe(true);
  });

  it('handles multipolygons', () => {
    const multi: Geometry = {
      type: 'MultiPolygon',
      coordinates: [
        [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
        [[[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]],
      ],
    };
    expect(inside([0.5, 0.5], multi)).toBe(true);
    expect(inside([5.5, 5.5], multi)).toBe(true);
    expect(inside([3, 3], multi)).toBe(false);
  });

  it('treats lines, points and null as containing nothing', () => {
    expect(inside([0, 0], { type: 'Point', coordinates: [0, 0] })).toBe(false);
    expect(inside([0, 0], null)).toBe(false);
  });
});

describe('bbox', () => {
  it('covers every outer ring', () => {
    expect(bbox(square(1, 2, 3))).toEqual([1, 2, 4, 5]);
    expect(unionBox([bbox(square(0, 0, 1)), bbox(square(5, -2, 1))])).toEqual([0, -2, 6, 1]);
  });
});

describe('line splitting', () => {
  const a: Point = [-78.5, -0.2];
  const b: Point = [-78.5, -0.19]; // about 1,106 m north

  it('splits a segment into pieces of at most the given length', () => {
    const pieces = segmentPieces(a, b, 30);
    expect(pieces.length).toBe(Math.ceil(dist(a, b) / 30));
    for (const p of pieces) expect(p.meters).toBeLessThanOrEqual(30);
  });

  it('keeps the total length', () => {
    const total = segmentPieces(a, b, 30).reduce((s, p) => s + p.meters, 0);
    expect(total).toBeCloseTo(dist(a, b), 6);
  });

  it('puts each piece at its midpoint', () => {
    const pieces = segmentPieces([0, 0], [0, 0.0004], 30); // about 44 m -> 2 pieces
    expect(pieces).toHaveLength(2);
    expect(pieces[0].mid[1]).toBeCloseTo(0.0001, 10);
    expect(pieces[1].mid[1]).toBeCloseTo(0.0003, 10);
  });

  it('gives one piece for a short or empty segment', () => {
    expect(segmentPieces(a, a, 30)).toEqual([{ mid: a, meters: 0 }]);
    expect(segmentPieces(a, [a[0], a[1] + 0.0001], 30)).toHaveLength(1);
  });

  it('splits a whole line segment by segment', () => {
    const c: Point = [-78.49, -0.19];
    const total = linePieces([a, b, c], 30).reduce((s, p) => s + p.meters, 0);
    expect(total).toBeCloseTo(dist(a, b) + dist(b, c), 6);
    expect(linePieces([a], 30)).toEqual([]);
  });
});

describe('gridInside', () => {
  it('keeps every sample of a square that fills its box', () => {
    const g = square(0, 0, 1);
    expect(gridInside(g, bbox(g), 10)).toHaveLength(100);
  });
  it('keeps about half of a right triangle', () => {
    const tri: Geometry = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [0, 1], [0, 0]]] };
    const n = gridInside(tri, [0, 0, 1, 1], 60).length;
    expect(n / 3600).toBeCloseTo(0.5, 1);
  });
});
