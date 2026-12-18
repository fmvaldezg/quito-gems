import { describe, expect, it } from 'vitest';
import { cellToChildPos, cellToParent, gridDisk } from 'h3-js';
import { TUNING, HEX_RES, type GemId } from '../src/config';
import { bbox, dist, inside, type Feature, type Geometry, type Point } from '../src/geo';
import {
  buildHexModel,
  cellsOrMiddle,
  decodeHomes,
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
import { checkHomes, DataError } from '../src/data/check';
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

describe('population over homes', () => {
  const grid = makeGrid([PARISH]);
  const ids = new Set(grid.map((h) => h.id));
  const g = square(-78.515, -0.215, 0.004);
  const census = fc([sector(g, 3000)]);
  const cells = cellsOrMiddle(g, 11);

  it('puts residents only where homes are, in proportion to them', () => {
    const homes = new Map([[cells[0], 1], [cells[5], 3]]);
    const placed = new Map<string, number>();
    const r = spreadPopulation(census, ids, PARISH.box, (c, n) => placed.set(c, n), homes);
    expect([...placed.keys()].sort()).toEqual([cells[0], cells[5]].sort());
    expect(placed.get(cells[0])).toBeCloseTo(750, 6);
    expect(placed.get(cells[5])).toBeCloseTo(2250, 6);
    expect(r.total).toBeCloseTo(3000, 6);
    expect(r.evenSectors).toBe(0);
  });

  it('spreads a sector with no homes evenly', () => {
    const elsewhere = new Map([[cellsOrMiddle(square(-78.505, -0.205, 0.001), 11)[0], 5]]);
    const placed = new Map<string, number>();
    const r = spreadPopulation(census, ids, PARISH.box, (c, n) => placed.set(c, n), elsewhere);
    expect(placed.size).toBe(cells.length);
    expect(r.total).toBeCloseTo(3000, 6);
    expect(r.evenSectors).toBe(1);
  });

  it('reads the prepared file format', () => {
    const parent = cellToParent(cells[0], HEX_RES);
    const file = { [parent]: [cellToChildPos(cells[0], HEX_RES), 4] };
    expect([...decodeHomes(file)]).toEqual([[cells[0], 4]]);
    const m = buildHexModel({ parishes: [PARISH], census, homes: file });
    expect(m.hexes.find((h) => h.id === parent)!.pop).toBeCloseTo(3000, 6);
    expect(m.hexes.reduce((s, h) => s + h.pop, 0)).toBeCloseTo(3000, 6);
  });

  it('rejects a file made for another grid', () => {
    expect(checkHomes({ res: 11, parentRes: 9, cells: { a: [0, 2] } })).toEqual({ a: [0, 2] });
    expect(() => checkHomes({ res: 10, parentRes: 9, cells: { a: [0, 2] } })).toThrow(DataError);
    expect(() => checkHomes({ res: 11, parentRes: 9, cells: { a: [0] } })).toThrow(DataError);
    expect(() => checkHomes({ res: 11, parentRes: 9, cells: { a: [0, -1] } })).toThrow(DataError);
    expect(() => checkHomes({ res: 11, parentRes: 9, cells: {} })).toThrow(DataError);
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

  it('counts ravine area within 800 m, across the parish border', () => {
    // A 1 ha ravine just east of the parish, outside it.
    const outside = square(-78.4995, -0.211, 0.001);
    const m = model({ ravines: fc([{ type: 'Feature', geometry: outside, properties: { superf_ha: 1 } }]) });
    const edge = m.hexes.reduce((a, b) => (dist(b.center, [-78.4995, -0.2105]) < dist(a.center, [-78.4995, -0.2105]) ? b : a));
    expect(edge.raw.ravineHa).toBeCloseTo(1, 6);
    expect(hexValue(edge, 'ravine', TUNING)).toBeCloseTo(1, 6);
    const far = m.hexes.reduce((a, b) => (dist(b.center, [-78.4995, -0.2105]) > dist(a.center, [-78.4995, -0.2105]) ? b : a));
    expect(far.raw.ravineHa).toBe(0);
  });

  it('averages street photo greenness within 800 m, with no value under 10 photos', () => {
    const photo = (pt: Point, greenview: number) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: pt }, properties: { greenview } });
    const near = Array.from({ length: 12 }, (_, i) => photo([-78.51 + i * 0.0001, -0.21], i < 6 ? 10 : 30));
    const m = model({ gvi: fc(near) });
    const mid = m.hexes.reduce((a, b) => (dist(b.center, [-78.51, -0.21]) < dist(a.center, [-78.51, -0.21]) ? b : a));
    expect(mid.raw.leafyN).toBe(12);
    expect(hexValue(mid, 'leafy', TUNING)).toBeCloseTo(20, 6);
    const few = model({ gvi: fc(near.slice(0, 9)) });
    const mid2 = few.hexes.find((h) => h.id === mid.id)!;
    expect(hexValue(mid2, 'leafy', TUNING)).toBeNull();
    // With no value it is left out, so a hexagon still gets a score from its other gems.
    const r = rankHexes(few.hexes, ['leafy', 'space'], { leafy: 1, space: 1 }, TUNING);
    const x = r.all.find((y) => y.hex.id === mid.id)!;
    expect(x.points!.leafy).toBeNull();
    expect(x.score).not.toBeNull();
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
    expect(hexValue(mid, 'tree', TUNING)).toBeCloseTo(50, 6);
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

  it('scores the Metro as the full distance minus the distance, and 0 beyond it', () => {
    const t = TUNING;
    expect(hexValue(hexWith('x', 100, { metroM: 400 }), 'metro', t)).toBe(t.metroFullM - 400);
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
    const r = rankHexes(m.hexes, ALL, EQUAL, TUNING);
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
    const r = rankHexes(hexes, ['space'], { space: 1 }, TUNING);
    expect(r.all[2]).toMatchObject({ scored: false, score: null, points: null });
    expect(r.all[1].score).toBe(100);
    expect(r.all[0].score).toBe(0);
    expect(r.order.map((x) => x.hex.id)).toEqual(['b', 'a']);
  });

  it('lists nothing when every slider is off', () => {
    const r = rankHexes([hexWith('a', 1000, { parkHa: 1 })], ['space'], { space: 0 }, TUNING);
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
    const r = rankHexes(hexes, ['space'], { space: 1 }, TUNING);
    const areas = findAreas(r.order, 0.15, 10);
    for (const a of areas) for (const id of a.ids) expect(r.all.find((x) => x.hex.id === id)!.scored).toBe(true);
    expect(areas.some((a) => a.ids.includes(far))).toBe(false);
    expect(areas[0].ids.length).toBeGreaterThan(1);
    expect(areas[0].ids.every((id) => ring.includes(id))).toBe(true);
    expect(areas[0].parish).toBe('TEST');
  });

  it('keeps each area inside one parish', () => {
    // c and its neighbours are the best hexagons; c is in parish B, its neighbours in A.
    const hexes = grid.map((h) => hexWith(h.id, 1000, { parkHa: ring.includes(h.id) ? 50 : 1 }));
    for (const h of hexes) h.parish = h.id === c ? 'B' : 'A';
    const r = rankHexes(hexes, ['space'], { space: 1 }, TUNING);
    const areas = findAreas(r.order, ring.length / grid.length, 10);
    const parishOf = new Map(hexes.map((h) => [h.id, h.parish]));
    for (const a of areas) for (const id of a.ids) expect(parishOf.get(id)).toBe(a.parish);
    const b = areas.find((a) => a.parish === 'B')!;
    expect(b.ids).toEqual([c]);
    expect(b.best.hex.id).toBe(c);
    // Without the parish split, c would join its neighbours into one area.
    expect(areas.filter((a) => a.parish === 'A').reduce((s, a) => s + a.ids.length, 0)).toBe(ring.length - 1);
  });

  it('takes the top share of scored hexagons', () => {
    const hexes = grid.map((h, i) => hexWith(h.id, 1000, { parkHa: i + 1 }));
    const r = rankHexes(hexes, ['space'], { space: 1 }, TUNING);
    const areas = findAreas(r.order, 0.1, 100);
    const used = areas.reduce((s, a) => s + a.ids.length, 0);
    expect(used).toBe(Math.ceil(grid.length * 0.1));
  });

  it('leaves out hexagons that score 0, and sorts areas by average score', () => {
    const hexes = grid.map((h) => hexWith(h.id, 1000));
    const r = rankHexes(hexes, ['space'], { space: 1 }, TUNING);
    expect(findAreas(r.order, 0.5, 10)).toEqual([]);

    const some = grid.map((h, i) => hexWith(h.id, 1000, { parkHa: i % 7 === 0 ? i : 0 }));
    const r2 = rankHexes(some, ['space'], { space: 1 }, TUNING);
    const areas = findAreas(r2.order, 1, 10);
    for (let i = 1; i < areas.length; i++) expect(areas[i - 1].score).toBeGreaterThanOrEqual(areas[i].score);
  });

  it('uses each grid hexagon as its own parent at resolution 9', () => {
    for (const h of grid.slice(0, 5)) expect(cellToParent(h.id, HEX_RES)).toBe(h.id);
  });
});
