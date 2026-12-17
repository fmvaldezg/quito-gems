import { describe, expect, it } from 'vitest';
import { cellToParent, gridDisk } from 'h3-js';
import { DEFAULT_TUNING, HEX_RES, type GemId } from '../src/config';
import { bbox, dist, inside, type Feature, type Geometry, type Point } from '../src/geo';
import {
  buildHexModel,
  cellsOrMiddle,
  emptyHexRaw,
  findAreas,
  hexAt,
  hexValue,
  makeGrid,
  PointIndex,
  rankHexes,
  spreadPopulation,
  type CensusProps,
  type Hex,
  type HexInput,
} from '../src/hex';
import type { ParkProps } from '../src/measure';
import { door, fc, lane, square } from './fixtures';

const ALL: GemId[] = ['space', 'near', 'tree', 'bike', 'metro'];
const EQUAL = Object.fromEntries(ALL.map((g) => [g, 1]));

/** One invented urban parish, about 2.2 km square. */
const PARISH_GEOM = square(-78.52, -0.22, 0.02);
const PARISH = { key: 'TEST', geometry: PARISH_GEOM, box: bbox(PARISH_GEOM) };
const sector = (g: Geometry, pobT: number): Feature<CensusProps> => ({ type: 'Feature', geometry: g, properties: { pobT } });
const parkF = (g: Geometry, p: ParkProps): Feature<ParkProps> => ({ type: 'Feature', geometry: g, properties: p });
/** Everyone spread evenly over the parish, so every hexagon has residents. */
const EVERYONE = fc([sector(PARISH_GEOM, 200_000)]);

function model(extra: Partial<HexInput> = {}) {
  return buildHexModel({ parishes: [PARISH], census: EVERYONE, ...extra });
}

function hexWith(id: string, pop: number, raw: Partial<Hex['raw']> = {}): Hex {
  return { id, center: [0, 0], parish: 'TEST', pop, raw: { ...emptyHexRaw(), ...raw } };
}

describe('grid', () => {
  it('covers the parish with resolution 9 hexagons centred inside it', () => {
    const grid = makeGrid([PARISH]);
    // About 4.9 km² at about 0.105 km² per hexagon.
    expect(grid.length).toBeGreaterThan(38);
    expect(grid.length).toBeLessThan(56);
    for (const h of grid) expect(inside(h.center, PARISH_GEOM)).toBe(true);
    expect(new Set(grid.map((h) => h.id)).size).toBe(grid.length);
  });

  it('finds the hexagon under a point, only inside the grid', () => {
    const ids = new Set(makeGrid([PARISH]).map((h) => h.id));
    expect(hexAt([-78.51, -0.21], ids)).not.toBeNull();
    expect(hexAt([-78.4, -0.1], ids)).toBeNull();
  });

  it('gives a shape too small for a cell center one cell at its middle', () => {
    const tiny = square(-78.51, -0.21, 0.00005); // about 5 m
    expect(cellsOrMiddle(tiny, 11)).toHaveLength(1);
    expect(cellsOrMiddle(null, 11)).toEqual([]);
  });
});

describe('population', () => {
  it('adds up to the census sectors inside the grid', () => {
    const grid = makeGrid([PARISH]);
    const ids = new Set(grid.map((h) => h.id));
    // Two sectors well inside the parish, away from its edges.
    const census = fc([sector(square(-78.515, -0.215, 0.004), 3000), sector(square(-78.508, -0.208, 0.004), 5000)]);
    const r = spreadPopulation(census, ids, PARISH.box);
    expect(r.insideSectors).toBe(8000);
    expect(r.total).toBeCloseTo(8000, 6);
    const perHex = [...r.byHex.values()].reduce((s, v) => s + v, 0);
    expect(perHex).toBeCloseTo(8000, 6);
  });

  it('places only the part of a sector that is inside the grid', () => {
    const ids = new Set(makeGrid([PARISH]).map((h) => h.id));
    // Half inside, half outside the parish, to the east.
    const census = fc([sector(square(-78.505, -0.21, 0.01), 1000)]);
    const r = spreadPopulation(census, ids, PARISH.box);
    expect(r.insideSectors).toBe(0);
    expect(r.total).toBeGreaterThan(350);
    expect(r.total).toBeLessThan(650);
  });

  it('adds up across the whole model', () => {
    const m = model();
    const total = m.hexes.reduce((s, h) => s + h.pop, 0);
    // The census sector is exactly the parish. Cells near its edge belong to hexagons centred
    // just outside it, which are not in the grid. In a parish this small the edge is about 9%
    // of the area; on the real map it is about 2%.
    expect(total / 200_000).toBeGreaterThan(0.85);
    expect(total / 200_000).toBeLessThan(1);
    expect(total).toBeCloseTo(m.stats.population, 6);
  });
});

describe('measures within 800 m', () => {
  it('counts a park just outside the parish', () => {
    // Park east of the parish border, outside it, listed under a rural parish.
    const outside = square(-78.4995, -0.211, 0.001);
    const m = model({ parks: fc([parkF(outside, { area_ha: 1.2, parroquia: 'NAYÓN' })]) });
    const edge = m.hexes.reduce((a, b) => (dist(b.center, [-78.4995, -0.2105]) < dist(a.center, [-78.4995, -0.2105]) ? b : a));
    expect(inside([-78.499, -0.2105], PARISH_GEOM)).toBe(false);
    expect(edge.raw.parks).toBe(1);
    expect(edge.raw.parkHa).toBeCloseTo(1.2, 6);
  });

  it('shares a park’s area over its cells, so a hexagon gets the part within reach', () => {
    // A long park: 0.03° (3.3 km) east-west, crossing the whole parish.
    const long = { type: 'Polygon', coordinates: [[[-78.525, -0.2105], [-78.495, -0.2105], [-78.495, -0.2095], [-78.525, -0.2095], [-78.525, -0.2105]]] } as Geometry;
    const m = model({ parks: fc([parkF(long, { area_ha: 30 })]) });
    const mid = m.hexes.find((h) => dist(h.center, [-78.51, -0.21]) < 300)!;
    expect(mid.raw.parks).toBe(1);
    expect(mid.raw.parkHa).toBeGreaterThan(10);
    expect(mid.raw.parkHa).toBeLessThan(20);
  });

  it('uses tree data only from parks that have it', () => {
    const a = square(-78.511, -0.211, 0.001);
    const b = square(-78.509, -0.209, 0.001);
    const m = model({
      parks: fc([
        parkF(a, { area_ha: 1, m2_arbolado: 5000, estado_dato: 'Con dato' }),
        parkF(b, { area_ha: 1, m2_arbolado: 10_000, estado_dato: 'Sin dato' }),
      ]),
    });
    const mid = m.hexes.find((h) => dist(h.center, [-78.51, -0.21]) < 300)!;
    expect(mid.raw.parks).toBe(2);
    expect(hexValue(mid, 'tree', DEFAULT_TUNING)).toBeCloseTo(50, 6);
  });

  it('adds only existing bike lane within reach', () => {
    const m = model({
      bikes: fc([lane([[-78.51, -0.215], [-78.51, -0.205]]), lane([[-78.511, -0.215], [-78.511, -0.205]], 'NO VIABLE')]),
    });
    const mid = m.hexes.find((h) => dist(h.center, [-78.51, -0.21]) < 200)!;
    // The lane is 1.1 km long; within 800 m of a center near it, almost all of it counts.
    expect(mid.raw.bikeKm).toBeGreaterThan(0.9);
    expect(mid.raw.bikeKm).toBeLessThan(1.2);
  });

  it('scores the Metro as 1600 minus the distance, and 0 beyond it', () => {
    const t = DEFAULT_TUNING;
    expect(hexValue(hexWith('x', 100, { metroM: 400 }), 'metro', t)).toBe(1200);
    expect(hexValue(hexWith('x', 100, { metroM: 2000 }), 'metro', t)).toBe(0);
    expect(hexValue(hexWith('x', 100), 'metro', t)).toBe(0); // no entrance at all
    const m = model({ metro: fc([door([-78.51, -0.21]), door(null)]) });
    expect(Math.min(...m.hexes.map((h) => h.raw.metroM))).toBeLessThan(250);
  });

  it('gives 0 to a hexagon with no gems nearby', () => {
    // Gems in the far north-east corner only.
    const m = model({
      parks: fc([parkF(square(-78.5015, -0.2015, 0.001), { area_ha: 1 })]),
      metro: fc([door([-78.501, -0.201])]),
    });
    const r = rankHexes(m.hexes, ALL, EQUAL, DEFAULT_TUNING);
    const far = r.all.find((x) => dist(x.hex.center, [-78.518, -0.218]) < 300)!;
    expect(far.scored).toBe(true);
    expect(far.score).toBe(0);
  });
});

describe('PointIndex', () => {
  it('finds the same points as checking every one', () => {
    const pts: Point[] = [];
    for (let i = 0; i < 400; i++) pts.push([-78.53 + (i % 20) * 0.002, -0.23 + Math.floor(i / 20) * 0.002]);
    const idx = new PointIndex(pts.map((pt, i) => ({ pt, item: i })));
    const q: Point = [-78.511, -0.212];
    const found: number[] = [];
    idx.near(q, 800, (i) => found.push(i));
    const brute = pts.flatMap((p, i) => (dist(p, q) <= 800 ? [i] : []));
    expect(found.sort((a, b) => a - b)).toEqual(brute);
  });
});

describe('ranking hexagons', () => {
  it('leaves hexagons with few residents out of the comparison', () => {
    const hexes = [
      hexWith('a', 1000, { parkHa: 1 }),
      hexWith('b', 1000, { parkHa: 2 }),
      hexWith('forest', 10, { parkHa: 500 }), // a big park where nobody lives
    ];
    const r = rankHexes(hexes, ['space'], { space: 1 }, DEFAULT_TUNING);
    expect(r.all[2]).toMatchObject({ scored: false, score: null, points: null });
    expect(r.all[1].score).toBe(100);
    expect(r.all[0].score).toBe(0);
    expect(r.order.map((x) => x.hex.id)).toEqual(['b', 'a']);
  });

  it('lists nothing when every slider is off', () => {
    const r = rankHexes([hexWith('a', 1000, { parkHa: 1 })], ['space'], { space: 0 }, DEFAULT_TUNING);
    expect(r.order).toEqual([]);
  });
});

describe('areas', () => {
  const grid = makeGrid([PARISH]);
  const c = grid[Math.floor(grid.length / 2)].id;
  const ring = gridDisk(c, 1).filter((id) => grid.some((h) => h.id === id)); // c and its neighbours

  it('joins touching top hexagons and never includes unscored ones', () => {
    // The best values are in c's neighbourhood; one isolated unscored hexagon has the most park.
    const far = grid.find((h) => !gridDisk(c, 3).includes(h.id))!.id;
    const hexes = grid.map((h) =>
      hexWith(h.id, h.id === far ? 0 : 1000, { parkHa: h.id === far ? 999 : ring.includes(h.id) ? 50 + ring.indexOf(h.id) : 1 }),
    );
    hexes.forEach((h, i) => (h.parish = grid[i].parish));
    const r = rankHexes(hexes, ['space'], { space: 1 }, DEFAULT_TUNING);
    const areas = findAreas(r.order, 0.15, 10);
    for (const a of areas) for (const id of a.ids) expect(r.all.find((x) => x.hex.id === id)!.scored).toBe(true);
    expect(areas.some((a) => a.ids.includes(far))).toBe(false);
    expect(areas[0].ids.length).toBeGreaterThan(1);
    expect(areas[0].ids.every((id) => ring.includes(id))).toBe(true);
    expect(areas[0].parish).toBe('TEST');
  });

  it('takes the top share of scored hexagons', () => {
    const hexes = grid.map((h, i) => hexWith(h.id, 1000, { parkHa: i + 1 }));
    const r = rankHexes(hexes, ['space'], { space: 1 }, DEFAULT_TUNING);
    const areas = findAreas(r.order, 0.1, 100);
    const used = areas.reduce((s, a) => s + a.ids.length, 0);
    expect(used).toBe(Math.ceil(grid.length * 0.1));
  });

  it('leaves out hexagons that score 0, and sorts areas by average score', () => {
    const hexes = grid.map((h) => hexWith(h.id, 1000));
    const r = rankHexes(hexes, ['space'], { space: 1 }, DEFAULT_TUNING);
    expect(findAreas(r.order, 0.5, 10)).toEqual([]);

    const some = grid.map((h, i) => hexWith(h.id, 1000, { parkHa: i % 7 === 0 ? i : 0 }));
    const r2 = rankHexes(some, ['space'], { space: 1 }, DEFAULT_TUNING);
    const areas = findAreas(r2.order, 1, 10);
    for (let i = 1; i < areas.length; i++) expect(areas[i - 1].score).toBeGreaterThanOrEqual(areas[i].score);
  });

  it('uses each grid hexagon as its own parent at resolution 9', () => {
    for (const h of grid.slice(0, 5)) expect(cellToParent(h.id, HEX_RES)).toBe(h.id);
  });
});
