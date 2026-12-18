import { describe, expect, it } from 'vitest';
import {
  applyMeasures,
  averageRaw,
  barrioAt,
  barrioName,
  makeBarrios,
  matchesSearch,
  rankBarrios,
  type Barrio,
  type BarrioProps,
} from '../src/barrio';
import { TUNING, type GemId } from '../src/config';
import { checkBarrios, DataError } from '../src/data/check';
import { bbox, type Feature, type Geometry } from '../src/geo';
import { emptyHexRaw, findAreas, rankHexes, type CensusProps } from '../src/hex';
import type { ParkProps } from '../src/measure';
import { buildModel, type ModelInput } from '../src/model';
import { door, fc, square } from './fixtures';

const ALL: GemId[] = ['space', 'near', 'tree', 'bike', 'metro'];
const EQUAL = Object.fromEntries(ALL.map((g) => [g, 1]));

/** One invented urban parish, about 2.2 km square. */
const PARISH_GEOM = square(-78.52, -0.22, 0.02);
const PARISH = { key: 'TEST', geometry: PARISH_GEOM, box: bbox(PARISH_GEOM) };
const sector = (g: Geometry, pobT: number): Feature<CensusProps> => ({ type: 'Feature', geometry: g, properties: { pobT } });
const parkF = (g: Geometry, p: ParkProps): Feature<ParkProps> => ({ type: 'Feature', geometry: g, properties: p });
const barrioF = (g: Geometry, nombre: string, id = nombre): Feature<BarrioProps> => ({
  type: 'Feature',
  geometry: g,
  properties: { id, nombre, parroquia: 'TEST', area_ha: 10 },
});

/** A rectangle `w` by `h` degrees with its south-west corner at (x, y). */
const rect = (x: number, y: number, w: number, h: number): Geometry => ({
  type: 'Polygon',
  coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]],
});
/** West and east halves of the parish. */
const WEST = rect(-78.52, -0.22, 0.01, 0.02);
const EAST = rect(-78.51, -0.22, 0.01, 0.02);

function run(barrioShapes: Feature<BarrioProps>[], extra: Partial<ModelInput> = {}) {
  const barrios = makeBarrios(fc(barrioShapes));
  const m = buildModel({
    parishes: [PARISH],
    census: fc([sector(PARISH_GEOM, 200_000)]),
    barrios: barrios.map((b) => b.geometry),
    ...extra,
  });
  applyMeasures(barrios, m.barrios!);
  return { barrios, m };
}

function barrioWith(id: string, pop: number, raw: Partial<Barrio['raw']> = {}): Barrio {
  const g = square(-78.52, -0.22, 0.001);
  return { id, name: id, side: null, parish: 'TEST', km2: 0.01, geometry: g, box: bbox(g), center: [0, 0], pop, raw: { ...emptyHexRaw(), ...raw } };
}

describe('names', () => {
  it('cleans the city’s uppercase names', () => {
    expect(barrioName('STA.ROSA')).toBe('Sta.Rosa');
    expect(barrioName('10 DE JUNIO')).toBe('10 de Junio');
    expect(barrioName('IÑAQUITO ALTO')).toBe('Iñaquito Alto');
    expect(barrioName('STA-ANITA DE SU')).toBe('Sta-Anita de Su');
  });

  it('treats "SIN NOMBRE n" and blanks as unnamed', () => {
    expect(barrioName('SIN NOMBRE 42')).toBeNull();
    expect(barrioName('  ')).toBeNull();
    expect(barrioName(null)).toBeNull();
  });

  it('tells apart same-named barrios in one parish by where they lie', () => {
    const f = (g: Geometry, nombre: string, id: string, parroquia = 'TEST'): Feature<BarrioProps> => ({
      type: 'Feature',
      geometry: g,
      properties: { id, nombre, parroquia, area_ha: 1 },
    });
    const b = makeBarrios(
      fc([
        f(square(-78.51, -0.20, 0.002), 'CALZADO', '1'), // north of the next one
        f(square(-78.5105, -0.21, 0.002), 'CALZADO', '2'),
        f(square(-78.53, -0.21, 0.002), 'EL INCA', '3'), // west of the next one
        f(square(-78.52, -0.2105, 0.002), 'EL INCA', '4'),
        f(square(-78.50, -0.20, 0.002), 'LA VICTORIA', '5'),
        f(square(-78.50, -0.22, 0.002), 'LA VICTORIA', '6', 'OTHER'), // another parish: no side needed
        f(square(-78.49, -0.20, 0.002), 'SIN NOMBRE 1', '7'),
        f(square(-78.49, -0.22, 0.002), 'SIN NOMBRE 2', '8'),
      ]),
    );
    expect(b.map((x) => x.side)).toEqual(['north', 'south', 'west', 'east', null, null, null, null]);
  });

  it('numbers them in ID order when more than two share a name', () => {
    const f = (x: number, id: string): Feature<BarrioProps> => ({
      type: 'Feature',
      geometry: square(x, -0.2, 0.002),
      properties: { id, nombre: 'BELLAVISTA', parroquia: 'TEST', area_ha: 1 },
    });
    expect(makeBarrios(fc([f(-78.5, 'b'), f(-78.51, 'c'), f(-78.52, 'a')])).map((x) => x.side)).toEqual([2, 3, 1]);
  });

  it('searches without case or accents', () => {
    expect(matchesSearch('Iñaquito Alto', 'inaquito')).toBe(true);
    expect(matchesSearch('Iñaquito Alto', 'PUENGASÍ')).toBe(false);
    expect(matchesSearch('Anything', '  ')).toBe(true);
  });
});

describe('the barrio file', () => {
  it('accepts a prepared file and rejects one without the expected fields', () => {
    expect(checkBarrios(fc([barrioF(WEST, 'A')])).features).toHaveLength(1);
    expect(() => checkBarrios(fc([{ type: 'Feature', geometry: WEST, properties: { name: 'A' } }]))).toThrow(DataError);
    expect(() => checkBarrios({ type: 'FeatureCollection', features: [] })).toThrow(DataError);
    expect(() => checkBarrios('<!doctype html>')).toThrow(DataError);
  });

  it('finds the barrio under a point', () => {
    const barrios = makeBarrios(fc([barrioF(WEST, 'WEST'), barrioF(EAST, 'EAST')]));
    expect(barrioAt(barrios, [-78.515, -0.215])?.id).toBe('WEST');
    expect(barrioAt(barrios, [-78.505, -0.215])?.id).toBe('EAST');
    expect(barrioAt(barrios, [-78.4, -0.1])).toBeUndefined();
  });
});

describe('measures', () => {
  it('places residents in the barrio they live in', () => {
    const { barrios, m } = run([barrioF(WEST, 'WEST'), barrioF(EAST, 'EAST')]);
    const total = barrios[0].pop + barrios[1].pop;
    // Everyone lives evenly over the parish, which the two barrios cover exactly.
    expect(total).toBeCloseTo(200_000, -1);
    expect(barrios[0].pop / total).toBeGreaterThan(0.45);
    expect(barrios[0].pop / total).toBeLessThan(0.55);
    // Hexagons know their barrio.
    expect(m.hex.hexes.every((h) => h.barrio === 0 || h.barrio === 1)).toBe(true);
  });

  it('measures from where residents live, not from empty land', () => {
    // People live only in the south-west corner of a big barrio; one park is right there.
    const corner = square(-78.52, -0.22, 0.004);
    const { barrios } = run([barrioF(PARISH_GEOM, 'BIG')], {
      census: fc([sector(corner, 3000)]),
      parks: fc([parkF(square(-78.5195, -0.2195, 0.001), { area_ha: 1 })]),
    });
    const b = barrios[0];
    expect(b.pop).toBeCloseTo(3000, 6);
    // Every resident has the park within 800 m, though most of the barrio does not.
    expect(b.raw.parks).toBeCloseTo(1, 6);
    expect(b.raw.parkHa).toBeCloseTo(1, 6);
  });

  it('counts a park just outside the barrio', () => {
    const small = square(-78.511, -0.211, 0.002);
    const { barrios } = run([barrioF(small, 'SMALL')], {
      parks: fc([parkF(square(-78.5085, -0.211, 0.001), { area_ha: 2 })]),
    });
    expect(barrios[0].raw.parks).toBeCloseTo(1, 6);
    expect(barrios[0].raw.parkHa).toBeCloseTo(2, 6);
  });

  it('averages the Metro distance over residents, and keeps "no Metro" as infinite', () => {
    expect(averageRaw([[{ ...emptyHexRaw(), metroM: 100 }, 3], [{ ...emptyHexRaw(), metroM: 500 }, 1]]).metroM).toBe(200);
    expect(averageRaw([[emptyHexRaw(), 1]]).metroM).toBe(Infinity);
    expect(averageRaw([[{ ...emptyHexRaw(), ravineHa: 4 }, 3], [{ ...emptyHexRaw(), ravineHa: 0 }, 1]]).ravineHa).toBe(3);
    // An entrance at the middle of a 1.1 x 2.2 km barrio where people live evenly: the
    // average resident is roughly 400 to 700 m away.
    const { barrios } = run([barrioF(WEST, 'WEST')], { metro: fc([door([-78.515, -0.21])]) });
    expect(barrios[0].raw.metroM).toBeGreaterThan(400);
    expect(barrios[0].raw.metroM).toBeLessThan(700);
  });

  it('gives a barrio where nobody lives no residents, and so no score', () => {
    const { barrios } = run([barrioF(WEST, 'WEST'), barrioF(EAST, 'EAST')], { census: fc([sector(WEST, 5000)]) });
    expect(barrios[1].pop).toBe(0);
    const r = rankBarrios(barrios, ['space'], { space: 1 }, TUNING);
    expect(r.all[1]).toMatchObject({ scored: false, score: null });
    expect(r.order.map((x) => x.barrio.id)).toEqual(['WEST']);
  });

  it('gives a barrio with no gems nearby 0', () => {
    const near = square(-78.503, -0.203, 0.002); // north-east corner
    const far = square(-78.52, -0.22, 0.002); // south-west corner, about 2.5 km away
    const { barrios } = run([barrioF(near, 'NEAR'), barrioF(far, 'FAR')], {
      parks: fc([parkF(square(-78.5025, -0.2025, 0.001), { area_ha: 1 })]),
      metro: fc([door([-78.502, -0.202])]),
    });
    const r = rankBarrios(barrios, ALL, EQUAL, TUNING);
    expect(r.all.find((x) => x.barrio.id === 'FAR')!.score).toBe(0);
    expect(r.order[0].barrio.id).toBe('NEAR');
  });

  it('names a hexagon area by the barrio of its best hexagon', () => {
    const { m } = run([barrioF(WEST, 'WEST'), barrioF(EAST, 'EAST')], {
      parks: fc([parkF(square(-78.5045, -0.2105, 0.001), { area_ha: 5 })]), // in the east half
    });
    const r = rankHexes(m.hex.hexes, ['space'], { space: 1 }, TUNING);
    const [best] = findAreas(r.order, 0.1, 10);
    expect(best.barrio).toBe(1);
    expect(best.barrio).toBe(best.best.hex.barrio);
  });
});

describe('ranking barrios', () => {
  it('uses its own resident cutoff', () => {
    const barrios = [barrioWith('a', 1000, { parkHa: 1 }), barrioWith('b', 120, { parkHa: 9 })];
    const r1 = rankBarrios(barrios, ['space'], { space: 1 }, { ...TUNING, barrioMinResidents: 100 });
    expect(r1.order.map((x) => x.barrio.id)).toEqual(['b', 'a']);
    const r2 = rankBarrios(barrios, ['space'], { space: 1 }, { ...TUNING, barrioMinResidents: 200 });
    expect(r2.order.map((x) => x.barrio.id)).toEqual(['a']);
    expect(r2.all[1].points).toBeNull();
  });

  it('lists nothing when every slider is off', () => {
    const r = rankBarrios([barrioWith('a', 1000, { parkHa: 1 })], ['space'], { space: 0 }, TUNING);
    expect(r.order).toEqual([]);
  });
});
