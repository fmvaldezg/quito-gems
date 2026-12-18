// Prepares public/data/homes.json: how many census buildings that may be homes lie in each
// fine cell (H3 resolution 11). The app spreads each census sector's residents over these
// buildings instead of evenly over the sector's land, so parks, ravines, sports fields and
// empty lots get no residents.
//
//   node scripts/prepare-homes.mjs /path/to/BNCPV22.gpkg
//
// BNCPV22.gpkg is INEC's 2022 census cartography (Marco Geoestadístico 2023, layer edif_p).
// Needs GDAL (ogr2ogr). The output is derived from INEC data whose license is not checked, so
// it is gitignored, like barrios.geojson.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellToChildPos, cellToParent, latLngToCell } from 'h3-js';

/**
 * West, south, east, north: the extent of the census sectors the app loads (those meeting the
 * envelope in CLAUDE.md), so every sector it spreads has all its buildings here.
 */
const BOX = [-78.69, -0.38, -78.4, 0.05];

/** Must match CELL_RES and HEX_RES in src/config.ts. */
const CELL_RES = 11;
const PARENT_RES = 9;

/**
 * Buildings that are not homes. `otros` marks empty lots; `cod_otros` marks other uses. An
 * "EDIFICIO IMPORTANTE" is mostly a shop, bank, police post or office; an "EDIFICIO DE
 * REFERENCIA" has no name or use, so it stays.
 */
const NOT_HOME = new Set([
  'PARQUE',
  'CAMPO DEPORTIVO',
  'EDIFICIO IMPORTANTE',
  'CASA COMUNAL',
  'EDIFICIO EDUCACIONAL',
  'TEMPLO RELIGIOSO',
  'ESTABLECIMIENTO DE SALUD',
  'GASOLINERA',
  'PLAZA',
  'CEMENTERIO',
]);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'homes.json');

const gpkg = process.argv[2];
if (!gpkg) {
  console.error('usage: node scripts/prepare-homes.mjs /path/to/BNCPV22.gpkg');
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), 'quito-homes-'));
try {
  const seq = join(tmp, 'edif.geojsonl');
  execFileSync('ogr2ogr', [
    '-f', 'GeoJSONSeq', seq, gpkg, 'edif_p',
    '-select', 'cod_otros,otros',
    '-spat', ...BOX.map(String), '-spat_srs', 'EPSG:4326',
    '-t_srs', 'EPSG:4326',
    '-lco', 'COORDINATE_PRECISION=6',
  ], { stdio: 'inherit' });

  const counts = new Map(); // fine cell -> homes
  const tally = { buildings: 0, homes: 0, outside: 0 };
  const dropped = {};
  for (const line of readFileSync(seq, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const f = JSON.parse(line);
    const g = f.geometry;
    if (!g) continue;
    const pts = g.type === 'Point' ? [g.coordinates] : g.type === 'MultiPoint' ? g.coordinates : [];
    const { cod_otros: use, otros } = f.properties;
    for (const [lng, lat] of pts) {
      if (lng < BOX[0] || lng > BOX[2] || lat < BOX[1] || lat > BOX[3]) {
        tally.outside++;
        continue;
      }
      tally.buildings++;
      const why = otros ? otros : NOT_HOME.has(use) ? use : null;
      if (why) {
        dropped[why] = (dropped[why] ?? 0) + 1;
        continue;
      }
      tally.homes++;
      const c = latLngToCell(lat, lng, CELL_RES);
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }

  // Grouped by resolution 9 parent: [child position, homes, child position, homes, ...].
  const cells = {};
  for (const [c, n] of [...counts].sort()) {
    const p = cellToParent(c, PARENT_RES);
    (cells[p] ??= []).push(cellToChildPos(c, PARENT_RES), n);
  }

  const out = {
    source: 'INEC, Censo de Población y Vivienda 2022, cartografía censal (Marco Geoestadístico 2023), edificios censales',
    exported: new Date().toISOString().slice(0, 10),
    res: CELL_RES,
    parentRes: PARENT_RES,
    box: BOX,
    homes: tally.homes,
    cells,
  };
  writeFileSync(OUT, JSON.stringify(out));
  console.log(`buildings in the box: ${tally.buildings}; homes: ${tally.homes} in ${counts.size} cells`);
  console.log('not homes:', Object.entries(dropped).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  console.log(`wrote ${OUT} (${Math.round(JSON.stringify(out).length / 1024)} KB)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
