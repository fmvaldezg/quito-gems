import { describe, expect, it } from 'vitest';
import { applyMeasures, makeBarrios, type BarrioProps } from '../src/barrio';
import { TUNING, GEMS, MIN_PLACES, type PlaceGemId } from '../src/config';
import { checkPlaces, DataError } from '../src/data/check';
import { bbox, dist, type Feature, type Geometry, type Point } from '../src/geo';
import { buildHexModel, hexValue, type CensusProps } from '../src/hex';
import { measure, placeCounts, usableGems, value, type PlaceProps } from '../src/measure';
import { buildModel } from '../src/model';
import { rank } from '../src/score';
import { EAST, fc, square, WEST } from './fixtures';

const place = (pt: Point, cat: PlaceGemId, name: string | null = null): Feature<PlaceProps> => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: pt },
  properties: { cat, name },
});
/** n places of one gem spread inside a small square. */
const many = (n: number, x: number, y: number, cat: PlaceGemId) =>
  Array.from({ length: n }, (_, i) => place([x + (i % 5) * 0.001, y + Math.floor(i / 5) * 0.001], cat));

describe('parish mode', () => {
  // WEST is about 1.1 km square with 10,000 residents; EAST the same size with 40,000.
  const data = (places: Feature<PlaceProps>[]) => ({ parishes: fc([WEST, EAST]), places: fc(places) });

  it('counts each place for the parish it is in, and ignores places outside', () => {
    const { parishes } = measure(
      data([place([-78.505, -0.195], 'market'), place([-78.495, -0.195], 'market'), place([-78.494, -0.194], 'library'), place([-78.3, -0.1], 'market')]),
    );
    expect(parishes[0].raw.places).toEqual({ market: 1 });
    expect(parishes[1].raw.places).toEqual({ market: 1, library: 1 });
    expect(placeCounts(parishes)).toEqual({ market: 2, library: 1 });
  });

  it('ranks places per km² or per 10,000 residents', () => {
    const { parishes } = measure(data([place([-78.505, -0.195], 'play'), place([-78.495, -0.195], 'play')]));
    const [w, e] = parishes;
    expect(value(w, 'play', 'area')).toBeCloseTo(1 / 1.23, 6);
    expect(value(w, 'play', 'people')).toBeCloseTo(1, 6);
    expect(value(e, 'play', 'people')).toBeCloseTo(0.25, 6);
    // Same count and area: a tie by area; by residents the smaller parish wins.
    const byPeople = rank(parishes, ['play'], { play: 1 }, 'people');
    expect(byPeople.order[0].parish.key).toBe(w.key);
  });

  it('hides a place gem with too few places, and every place gem before counting', () => {
    const counts = { market: MIN_PLACES, library: MIN_PLACES - 1, culture: 50, play: 0 };
    const shown = usableGems(GEMS, [], counts).map((g) => g.id);
    expect(shown).toContain('market');
    expect(shown).toContain('culture');
    expect(shown).not.toContain('library');
    expect(shown).not.toContain('play');
    expect(usableGems(GEMS, [], null).some((g) => g.source === 'places')).toBe(false);
    expect(usableGems(GEMS, ['places'], counts).some((g) => g.source === 'places')).toBe(false);
  });
});

describe('hexagon and barrio modes', () => {
  const PARISH_GEOM = square(-78.52, -0.22, 0.02);
  const PARISH = { key: 'TEST', geometry: PARISH_GEOM, box: bbox(PARISH_GEOM) };
  const census = fc<CensusProps>([{ type: 'Feature', geometry: PARISH_GEOM, properties: { pobT: 200_000 } }]);

  it('counts places within 800 m, including one just outside the parish', () => {
    // A library 50 m east of the parish border.
    const m = buildHexModel({ parishes: [PARISH], census, places: fc([place([-78.4995, -0.21], 'library')]) });
    const edge = m.hexes.reduce((a, b) => (dist(b.center, [-78.5, -0.21]) < dist(a.center, [-78.5, -0.21]) ? b : a));
    expect(edge.raw.places.library).toBe(1);
    expect(hexValue(edge, 'library', TUNING)).toBe(1);
    const far = m.hexes.find((h) => dist(h.center, [-78.4995, -0.21]) > 900)!;
    expect(hexValue(far, 'library', TUNING)).toBe(0);
  });

  it('averages a barrio’s place counts over its residents', () => {
    // People live only in the south-west corner of a big barrio; 3 markets are right there.
    const g: Geometry = PARISH_GEOM;
    const barrios = makeBarrios(fc<BarrioProps>([{ type: 'Feature', geometry: g, properties: { id: 'B', nombre: 'B', parroquia: 'TEST' } }]));
    const m = buildModel({
      parishes: [PARISH],
      census: fc<CensusProps>([{ type: 'Feature', geometry: square(-78.52, -0.22, 0.004), properties: { pobT: 3000 } }]),
      places: fc(many(3, -78.519, -0.219, 'market')),
      barrios: barrios.map((b) => b.geometry),
    });
    applyMeasures(barrios, m.barrios!);
    expect(barrios[0].raw.places.market).toBeCloseTo(3, 6);
  });
});

describe('the places file', () => {
  const file = (features: unknown[], extra: object = {}) => ({ type: 'FeatureCollection', features, ...extra });

  it('keeps points of known gems and reads the OpenStreetMap date', () => {
    const r = checkPlaces(
      file(
        [
          place([-78.5, -0.2], 'market', 'Mercado Central'),
          { type: 'Feature', geometry: { type: 'Point', coordinates: [-78.5, -0.2] }, properties: { cat: 'fountain' } },
          { type: 'Feature', geometry: null, properties: { cat: 'market' } },
        ],
        { osm_data: '2026-12-16T21:21:18Z' },
      ),
    );
    expect(r.fc.features.map((f) => f.properties.name)).toEqual(['Mercado Central']);
    expect(r.osmDate).toBe('2026-12-16');
  });

  it('rejects a file with nothing usable', () => {
    expect(() => checkPlaces(file([]))).toThrow(DataError);
    expect(() => checkPlaces('<!doctype html>')).toThrow(DataError);
  });
});
