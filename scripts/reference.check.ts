// Checks the ranking against the reference result in CLAUDE.md, using real city data.
//
//   npm run check:reference            uses .cache/city/ if present, else fetches (5 layers)
//   REFRESH=1 npm run check:reference  fetches again
//
// .cache/ is gitignored: city data must not be committed until the license is confirmed.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { AREAS_LISTED, DEFAULT_TUNING, GEMS, SOURCES, type SourceId } from '../src/config';
import { fetchLayer } from '../src/data/fetch';
import type { FeatureCollection } from '../src/geo';
import { measure, nameKey, type CityData } from '../src/measure';
import { rank } from '../src/score';
import { buildHexModel, findAreas, rankHexes, type CensusProps } from '../src/hex';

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

async function cityData(): Promise<CityData & { census: FeatureCollection<CensusProps> }> {
  const entries = await Promise.all(SOURCES.map(async (s) => [s.id, await layer(s.id)] as const));
  return Object.fromEntries(entries) as unknown as CityData & { census: FeatureCollection<CensusProps> };
}

it('matches the reference ranking', async () => {
  const data = await cityData();
  console.log(
    'rows:',
    SOURCES.map((s) => `${s.id} ${data[s.id]?.features.length}`).join(', '),
  );

  const { parishes } = measure(data);
  const ids = GEMS.map((g) => g.id);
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
  const ids = GEMS.map((g) => g.id);
  const w = Object.fromEntries(ids.map((id) => [id, 1]));
  const t1 = performance.now();
  const r = rankHexes(model.hexes, ids, w, DEFAULT_TUNING);
  const areas = findAreas(r.order, DEFAULT_TUNING.topShare, AREAS_LISTED);
  const msRank = performance.now() - t1;
  const name = new Map(parishes.map((p) => [p.key, p.name]));
  const parishPop = parishes.reduce((s, p) => s + p.pop, 0);

  console.log(
    [
      `hexagons: ${model.hexes.length}, scored (>= ${DEFAULT_TUNING.minResidents} residents): ${r.order.length}`,
      `residents in hexagons: ${Math.round(model.stats.population)}; census sectors wholly inside: ${Math.round(model.stats.insideSectors)}; parish layer total: ${parishPop}`,
      `build: ${Math.round(ms)} ms, weighting + areas: ${Math.round(msRank)} ms`,
      'top areas (equal weights):',
      ...areas.map((a, i) => `${String(i + 1).padStart(2)}. ${name.get(a.parish)!.padEnd(22)} ${Math.round(a.score)}  (${a.ids.length} hexagons, ~${Math.round(a.pop)} residents)`),
    ].join('\n'),
  );

  expect(areas.every((a) => a.ids.every((id) => r.all.find((x) => x.hex.id === id)!.scored))).toBe(true);
  expect(model.stats.population).toBeGreaterThanOrEqual(model.stats.insideSectors);
});
