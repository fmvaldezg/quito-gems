import { describe, expect, it } from 'vitest';
import {
  addBikes,
  addMetroAndCenters,
  addLeafy,
  addParks,
  addRavines,
  makeParishes,
  measure,
  metroPoints,
  nameKey,
  titleCase,
  value,
} from '../src/measure';
import { inside } from '../src/geo';
import { door, EAST, fc, lane, park, square, WEST } from './fixtures';

const two = () => makeParishes(fc([WEST, EAST]));

describe('names', () => {
  it('matches across case, accents and spaces', () => {
    expect(nameKey('Iñaquito')).toBe('INAQUITO');
    expect(nameKey(' IÑAQUITO ')).toBe(nameKey('iñaquito'));
    expect(nameKey('Centro Histórico')).toBe(nameKey('CENTRO HISTORICO'));
    expect(nameKey('Puengasí')).toBe('PUENGASI');
    expect(nameKey(null)).toBe('');
  });

  it('keeps accents in display names', () => {
    expect(titleCase('IÑAQUITO')).toBe('Iñaquito');
    expect(titleCase('LA MAGDALENA')).toBe('La Magdalena');
    expect(titleCase('COCHAPAMBA DEL NORTE')).toBe('Cochapamba del Norte');
  });
});

describe('makeParishes', () => {
  it('reads residents and area', () => {
    const [w] = two();
    expect(w.name).toBe('Iñaquito');
    expect(w.key).toBe('INAQUITO');
    expect(w.pop).toBe(10_000);
    expect(w.km2).toBeCloseTo(1.23);
  });
});

describe('parks', () => {
  it('joins by parroquia name regardless of case and accents', () => {
    const ps = two();
    addParks(ps, fc([park({ parroquia: 'iñaquito', area_ha: 2 }), park({ parroquia: 'Centro Histórico', area_ha: 1 })]));
    expect(ps[0].raw.parks).toBe(1);
    expect(ps[0].raw.parkHa).toBe(2);
    expect(ps[1].raw.parks).toBe(1);
  });

  it('ignores parks in parishes that are not in the list', () => {
    const ps = two();
    addParks(ps, fc([park({ parroquia: 'NAYÓN', area_ha: 5 }), park({ parroquia: null, area_ha: 5 })]));
    expect(ps[0].raw.parks + ps[1].raw.parks).toBe(0);
  });

  it('counts tree cover only for parks with data, on both sides of the ratio', () => {
    const ps = two();
    addParks(
      ps,
      fc([
        park({ parroquia: 'INAQUITO', area_ha: 2, m2_arbolado: 10_000, estado_dato: 'Con dato' }),
        park({ parroquia: 'INAQUITO', area_ha: 8, m2_arbolado: 80_000, estado_dato: 'Sin dato' }),
      ]),
    );
    const w = ps[0];
    expect(w.raw.parkHa).toBe(10);
    expect(w.raw.treeBase).toBe(2);
    expect(w.raw.treeHa).toBe(1);
    expect(value(w, 'tree', 'area')).toBe(50);
  });

  it('treats missing area as 0', () => {
    const ps = two();
    addParks(ps, fc([park({ parroquia: 'INAQUITO', area_ha: null })]));
    expect(ps[0].raw.parks).toBe(1);
    expect(ps[0].raw.parkHa).toBe(0);
  });
});

describe('bike lanes', () => {
  it('counts only existing lanes', () => {
    const ps = two();
    addBikes(ps, fc([lane([[-78.505, -0.199], [-78.505, -0.191]], 'NO EXISTENTE')]));
    expect(ps[0].raw.bikeKm).toBe(0);
  });

  it('measures a lane fully inside one parish', () => {
    const ps = two();
    addBikes(ps, fc([lane([[-78.505, -0.199], [-78.505, -0.191]])])); // 0.008° north, about 885 m
    expect(ps[0].raw.bikeKm).toBeCloseTo(0.8846, 3);
    expect(ps[1].raw.bikeKm).toBe(0);
  });

  it('splits a lane that crosses a border between the parishes', () => {
    const ps = two();
    // East-west, from 0.004° inside West to 0.006° inside East.
    addBikes(ps, fc([lane([[-78.504, -0.195], [-78.494, -0.195]])]));
    const [w, e] = ps;
    expect(w.raw.bikeKm / (w.raw.bikeKm + e.raw.bikeKm)).toBeCloseTo(0.4, 1);
  });

  it('drops pieces outside every parish', () => {
    const ps = two();
    addBikes(ps, fc([lane([[-78.6, -0.3], [-78.6, -0.29]])]));
    expect(ps[0].raw.bikeKm + ps[1].raw.bikeKm).toBe(0);
  });
});

describe('Metro coverage', () => {
  it('skips entrances with no geometry', () => {
    expect(metroPoints(fc([door([-78.5, -0.2]), door(null)]))).toHaveLength(1);
    expect(metroPoints(undefined)).toEqual([]);
  });

  it('is 100% when every point is within 800 m', () => {
    const ps = two();
    // The squares are about 1.1 km wide, so every corner is within 800 m of the middle.
    addMetroAndCenters(ps, [[-78.505, -0.195]]);
    expect(value(ps[0], 'metro', 'area')).toBe(100);
  });

  it('is 0% with no entrance nearby', () => {
    const ps = two();
    addMetroAndCenters(ps, [[-78.6, -0.3]]);
    expect(ps[0].raw.metro).toBe(0);
    addMetroAndCenters(ps, []);
    expect(ps[1].raw.metro).toBe(0);
  });

  it('is partial for an entrance on the shared border', () => {
    const ps = two();
    addMetroAndCenters(ps, [[-78.5, -0.195]]);
    expect(ps[0].raw.metro).toBeGreaterThan(0.3);
    expect(ps[0].raw.metro).toBeLessThan(0.8);
    expect(ps[0].raw.metro).toBeCloseTo(ps[1].raw.metro, 2);
  });

  it('puts the center inside the parish', () => {
    const ps = two();
    addMetroAndCenters(ps, []);
    for (const p of ps) expect(inside(p.center, p.geometry)).toBe(true);
  });
});

describe('ravines', () => {
  const ravine = (g: ReturnType<typeof square>, ha: number) => ({ type: 'Feature' as const, geometry: g, properties: { superf_ha: ha } });

  it('estimates the share of the parish that is ravine, as % or m² per resident', () => {
    const ps = two();
    // The west half of WEST (0.005° of its 0.01° width), and nothing in EAST.
    addRavines(ps, fc([ravine({ type: 'Polygon', coordinates: [[[-78.51, -0.2], [-78.505, -0.2], [-78.505, -0.19], [-78.51, -0.19], [-78.51, -0.2]]] }, 61)]));
    expect(value(ps[0], 'ravine', 'area')).toBeGreaterThan(45);
    expect(value(ps[0], 'ravine', 'area')).toBeLessThan(55);
    // About 61 ha for 10,000 residents: about 61 m² each.
    expect(value(ps[0], 'ravine', 'people')).toBeGreaterThan(55);
    expect(value(ps[0], 'ravine', 'people')).toBeLessThan(67);
    expect(value(ps[1], 'ravine', 'area')).toBe(0);
  });

  it('splits a ravine across a border by where it lies', () => {
    const ps = two();
    // Straddles the border at x -78.50: two thirds in WEST, one third in EAST.
    addRavines(ps, fc([ravine({ type: 'Polygon', coordinates: [[[-78.502, -0.2], [-78.499, -0.2], [-78.499, -0.19], [-78.502, -0.19], [-78.502, -0.2]]] }, 33)]));
    expect(ps[0].raw.ravineHa / ps[1].raw.ravineHa).toBeGreaterThan(1.6);
    expect(ps[0].raw.ravineHa / ps[1].raw.ravineHa).toBeLessThan(2.5);
  });
});

describe('leafy streets', () => {
  const photo = (x: number, greenview: number) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [x, -0.195] as [number, number] }, properties: { greenview } });

  it('averages the photos inside the parish, with no value under 50 photos', () => {
    const ps = two();
    const west = Array.from({ length: 60 }, (_, i) => photo(-78.509 + i * 0.0001, i % 2 ? 10 : 20));
    const east = Array.from({ length: 49 }, (_, i) => photo(-78.499 + i * 0.0001, 40));
    addLeafy(ps, fc([...west, ...east]));
    expect(value(ps[0], 'leafy', 'area')).toBeCloseTo(15, 6);
    expect(value(ps[0], 'leafy', 'people')).toBeCloseTo(15, 6);
    expect(value(ps[1], 'leafy', 'area')).toBeNull();
    // Running it again does not add twice.
    addLeafy(ps, fc(west));
    expect(ps[0].raw.leafyN).toBe(60);
  });
});

describe('value', () => {
  it('compares by area or by residents', () => {
    const { parishes } = measure({
      parishes: fc([WEST, EAST]),
      parks: fc([park({ parroquia: 'INAQUITO', area_ha: 12.3 }), park({ parroquia: 'INAQUITO', area_ha: 0 })]),
    });
    const w = parishes[0];
    expect(value(w, 'space', 'area')).toBeCloseTo(10); // 12.3 ha of 123 ha
    expect(value(w, 'space', 'people')).toBeCloseTo(12.3); // 123,000 m² / 10,000 people
    expect(value(w, 'near', 'area')).toBeCloseTo(2 / 1.23);
    expect(value(w, 'near', 'people')).toBeCloseTo(2);
  });

  it('gives 0 instead of Infinity when there are no residents', () => {
    const ps = makeParishes(fc([{ ...WEST, properties: { ...WEST.properties, pob_t: 0 } }]));
    ps[0].raw.parks = 3;
    expect(value(ps[0], 'near', 'people')).toBe(0);
  });

  it('measures with missing optional sources', () => {
    const { parishes } = measure({ parishes: fc([WEST, EAST]) });
    for (const p of parishes) for (const id of ['space', 'near', 'tree', 'bike', 'metro'] as const) {
      expect(value(p, id, 'area')).toBe(0);
    }
  });
});
