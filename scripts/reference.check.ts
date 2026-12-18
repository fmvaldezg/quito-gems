// Checks the ranking against the reference result in CLAUDE.md, using real city data.
//
//   npm run check:reference            uses .cache/city/ if present, else fetches (5 layers)
//   REFRESH=1 npm run check:reference  fetches again
//
// .cache/ is gitignored: city data must not be committed until the license is confirmed.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { AREAS_LISTED, TUNING, GEMS, SOURCES, type GemId, type SourceId } from '../src/config';
import { fetchLayer } from '../src/data/fetch';
import type { FeatureCollection } from '../src/geo';
import { measure, nameKey, placeCounts, type CityData } from '../src/measure';
import { checkHomes, checkPlaces } from '../src/data/check';
import { rank } from '../src/score';
import { buildHexModel, findAreas, rankHexes, type CensusProps, type HomeCells } from '../src/hex';
import { applyMeasures, makeBarrios, rankBarrios, type BarrioProps } from '../src/barrio';
import { buildModel } from '../src/model';

const DIR = join(process.cwd(), '.cache', 'city');

/** Five city gems, weighted equally, by area, on 2026-12-16 data. */
const REFERENCE_TOP = [
  ['La Magdalena', 86],
  ['San Bartolo', 83],
  ['Iñaquito', 76],
  ['Centro Histórico', 74],
  ['Solanda', 73],
] as const;
const REFERENCE_LAST = ['El Condado', 6] as const;
/** The reference result and the summaries use the five original city gems, so newer gems cannot shift them. */
const CITY_GEMS: GemId[] = ['space', 'near', 'tree', 'bike', 'metro'];

async function layer(id: SourceId): Promise<FeatureCollection> {
  const file = join(DIR, id + '.json');
  if (!process.env.REFRESH && existsSync(file)) {
    return JSON.parse(readFileSync(file, 'utf8')) as FeatureCollection;
  }
  const def = SOURCES.find((s) => s.id === id)!;
  const { fc, warnings } = await fetchLayer(def);
  for (const w of warnings) console.warn('warning:', w);
  mkdirSync(DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(fc));
  return fc;
}

/** Homes per fine cell (scripts/prepare-homes.mjs), if prepared. Without it, sectors are spread evenly, as in the app. */
const HOMES_FILE = join(process.cwd(), 'public', 'data', 'homes.json');
const homes: HomeCells | undefined = existsSync(HOMES_FILE) ? checkHomes(JSON.parse(readFileSync(HOMES_FILE, 'utf8'))) : undefined;

async function cityData(): Promise<CityData & { census: FeatureCollection<CensusProps>; homes?: HomeCells }> {
  const entries = await Promise.all(SOURCES.map(async (s) => [s.id, await layer(s.id)] as const));
  return { ...(Object.fromEntries(entries) as unknown as CityData & { census: FeatureCollection<CensusProps> }), homes };
}

it('matches the reference ranking', async () => {
  const data = await cityData();
  console.log(
    'rows:',
    SOURCES.map((s) => `${s.id} ${data[s.id]?.features.length}`).join(', '),
  );

  const { parishes } = measure(data);
  const ids = CITY_GEMS;
  const w = Object.fromEntries(ids.map((id) => [id, 1]));
  const { order } = rank(parishes, ids, w, 'area');

  const rows = order.map((x, i) => `${String(i + 1).padStart(2)}. ${x.parish.name.padEnd(22)} ${Math.round(x.score!)}`);
  console.log(rows.join('\n'));

  expect(order).toHaveLength(32);
  const top = order.slice(0, 5).map((x) => [nameKey(x.parish.name), Math.round(x.score!)]);
  expect(top).toEqual(REFERENCE_TOP.map(([n, s]) => [nameKey(n), s]));
  const last = order[order.length - 1];
  expect([nameKey(last.parish.name), Math.round(last.score!)]).toEqual([nameKey(REFERENCE_LAST[0]), REFERENCE_LAST[1]]);
});

// Not a pass/fail check: prints what is needed to review the hexagon starting values.
it('summarises hexagon mode', async () => {
  const data = await cityData();
  const { parishes } = measure(data);
  const t0 = performance.now();
  const model = buildHexModel({ ...data, parishes });
  const ms = performance.now() - t0;
  const ids = CITY_GEMS;
  const w = Object.fromEntries(ids.map((id) => [id, 1]));
  const t1 = performance.now();
  const r = rankHexes(model.hexes, ids, w, TUNING);
  const areas = findAreas(r.order, TUNING.topShare, AREAS_LISTED);
  const msRank = performance.now() - t1;
  const name = new Map(parishes.map((p) => [p.key, p.name]));
  const parishPop = parishes.reduce((s, p) => s + p.pop, 0);

  console.log(
    [
      `hexagons: ${model.hexes.length}, scored (>= ${TUNING.minResidents} residents): ${r.order.length}`,
      `residents in hexagons: ${Math.round(model.stats.population)}; census sectors wholly inside: ${Math.round(model.stats.insideSectors)}; parish layer total: ${parishPop}`,
      homes ? `residents spread over homes; sectors spread evenly for want of homes: ${model.stats.evenSectors}` : 'no homes file: residents spread evenly over each sector',
      `build: ${Math.round(ms)} ms, weighting + areas: ${Math.round(msRank)} ms`,
      'top areas (equal weights):',
      ...areas.map((a, i) => `${String(i + 1).padStart(2)}. ${name.get(a.parish)!.padEnd(22)} ${Math.round(a.score)}  (${a.ids.length} hexagons, ~${Math.round(a.pop)} residents)`),
    ].join('\n'),
  );

  expect(areas.every((a) => a.ids.every((id) => r.all.find((x) => x.hex.id === id)!.scored))).toBe(true);
  expect(model.stats.population).toBeGreaterThanOrEqual(model.stats.insideSectors);
});

// Not a pass/fail check. Needs public/data/barrios.geojson (scripts/prepare-barrios.sh).
const BARRIO_FILE = join(process.cwd(), 'public', 'data', 'barrios.geojson');
it.skipIf(!existsSync(BARRIO_FILE))('summarises barrio mode', async () => {
  const data = await cityData();
  const { parishes } = measure(data);
  const barrios = makeBarrios(JSON.parse(readFileSync(BARRIO_FILE, 'utf8')) as FeatureCollection<BarrioProps>);
  const t0 = performance.now();
  const m = buildModel({ ...data, parishes, barrios: barrios.map((b) => b.geometry) });
  const ms = performance.now() - t0;
  applyMeasures(barrios, m.barrios!);
  const ids = CITY_GEMS;
  const w = Object.fromEntries(ids.map((id) => [id, 1]));
  const r = rankBarrios(barrios, ids, w, TUNING);
  const name = new Map(parishes.map((p) => [p.key, p.name]));
  const label = (b: (typeof barrios)[number]) =>
    `${b.name ?? '(unnamed)'}${b.side != null ? ` (${b.side})` : ''}, ${name.get(b.parish) ?? b.parish}`;
  const named = m.hex.hexes.filter((h) => (h.barrio ?? -1) >= 0).length;
  const areas = findAreas(rankHexes(m.hex.hexes, ids, w, TUNING).order, TUNING.topShare, AREAS_LISTED);

  console.log(
    [
      `barrios: ${barrios.length}, scored (>= ${TUNING.barrioMinResidents} residents): ${r.order.length}`,
      `residents in barrios: ${Math.round(barrios.reduce((s, b) => s + b.pop, 0))}; in hexagons: ${Math.round(m.hex.stats.population)}`,
      `hexagons and barrios built in ${Math.round(ms)} ms; hexagons inside a barrio: ${named} of ${m.hex.hexes.length}`,
      'top barrios (equal weights):',
      ...r.order.slice(0, 10).map((x, i) => `${String(i + 1).padStart(2)}. ${label(x.barrio).padEnd(40)} ${Math.round(x.score!)}  (~${Math.round(x.barrio.pop)} residents)`),
      'top hexagon areas (parish, near the barrio of the best hexagon):',
      ...areas.map((a, i) => {
        const b = a.barrio >= 0 ? barrios[a.barrio] : null;
        const near = b?.name ? b.name + (b.side != null ? ` (${b.side})` : '') : null;
        return `${String(i + 1).padStart(2)}. ${(name.get(a.parish)! + (near ? `, near ${near}` : '')).padEnd(40)} ${Math.round(a.score)}`;
      }),
    ].join('\n'),
  );

  expect(r.order.every((x) => x.barrio.pop >= TUNING.barrioMinResidents)).toBe(true);
  // Barrios cover the urban parishes, so they hold about as many residents as the hexagons.
  const inBarrios = barrios.reduce((s, b) => s + b.pop, 0);
  expect(inBarrios / m.hex.stats.population).toBeGreaterThan(0.95);
});

// Not a pass/fail check. Needs public/data/osm-places.geojson (scripts/prepare-osm.mjs).
const PLACES_FILE = join(process.cwd(), 'public', 'data', 'osm-places.geojson');
it.skipIf(!existsSync(PLACES_FILE))('summarises places from OpenStreetMap', async () => {
  const data = await cityData();
  const json = JSON.parse(readFileSync(PLACES_FILE, 'utf8'));
  const { fc: places, osmDate } = checkPlaces(json);
  const { parishes } = measure({ ...data, places });
  const counts = placeCounts(parishes);
  const placeIds = GEMS.filter((g) => g.source === 'places').map((g) => g.id);
  const all = GEMS.map((g) => g.id);
  const { order } = rank(parishes, all, Object.fromEntries(all.map((id) => [id, 1])), 'area');
  console.log(
    [
      `OpenStreetMap data of ${osmDate}, exported ${json.exported}: ${places.features.length} places in the box`,
      'inside the urban parishes: ' + placeIds.map((id) => `${id} ${counts[id as keyof typeof counts] ?? 0}`).join(', '),
      `top parishes, all ${all.length} gems equal, by area:`,
      ...order.slice(0, 5).map((x, i) => `${String(i + 1).padStart(2)}. ${x.parish.name.padEnd(22)} ${Math.round(x.score!)}`),
    ].join('\n'),
  );
  for (const id of placeIds) expect(counts[id as keyof typeof counts] ?? 0).toBeGreaterThan(0);
});

// Not a pass/fail check. Shows what spreading residents over homes changes. Needs public/data/homes.json.
it.skipIf(!homes)('compares spreading over homes with spreading evenly', async () => {
  const data = await cityData();
  const { parishes } = measure(data);
  const ids = CITY_GEMS;
  const w = Object.fromEntries(ids.map((id) => [id, 1]));
  const byHomes = buildHexModel({ ...data, parishes });
  const even = buildHexModel({ ...data, parishes, homes: undefined });
  const min = TUNING.minResidents;
  const scored = (m: typeof even) => new Set(m.hexes.filter((h) => h.pop >= min).map((h) => h.id));
  const a = scored(even);
  const b = scored(byHomes);
  const lost = [...a].filter((id) => !b.has(id)).length;
  const gained = [...b].filter((id) => !a.has(id)).length;
  const areas = findAreas(rankHexes(byHomes.hexes, ids, w, TUNING).order, TUNING.topShare, AREAS_LISTED);
  const name = new Map(parishes.map((p) => [p.key, p.name]));
  console.log(
    [
      `hexagons with >= ${min} residents: evenly ${a.size}, over homes ${b.size} (${lost} drop out, ${gained} come in)`,
      `residents in hexagons: evenly ${Math.round(even.stats.population)}, over homes ${Math.round(byHomes.stats.population)}`,
      `sectors spread evenly for want of homes: ${byHomes.stats.evenSectors} of ${even.stats.evenSectors}`,
      'top hexagon areas over homes (equal weights):',
      ...areas.map((x, i) => `${String(i + 1).padStart(2)}. ${name.get(x.parish)!.padEnd(22)} ${Math.round(x.score)}  (${x.ids.length} hexagons)`),
    ].join('\n'),
  );
  // Spreading differently moves residents between hexagons but must not lose them.
  expect(Math.abs(byHomes.stats.population - even.stats.population) / even.stats.population).toBeLessThan(0.02);
});
