// Prepares public/data/osm-places.geojson from an OpenStreetMap extract.
//
//   curl -LO https://download.geofabrik.de/south-america/ecuador-latest.osm.pbf
//   node scripts/prepare-osm.mjs ecuador-latest.osm.pbf
//
// Needs osmium-tool (Homebrew: osmium-tool). Overpass is not used: CLAUDE.md explains why.
// The output is © OpenStreetMap contributors, ODbL; it may be committed with that credit.
//
// To add a place gem: add a rule to RULES and its tags to FILTERS, add the gem to GEMS in
// src/config.ts and its words to src/ui/text.ts, then run this again.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Area to export, as in CLAUDE.md: west, south, east, north. */
const BOX = [-78.62, -0.4, -78.38, -0.04];

/** osmium tags-filter expressions: everything any rule below may match. */
const FILTERS = [
  'nwr/amenity=marketplace,library,public_bookcase,theatre,arts_centre',
  'nwr/tourism=museum,viewpoint',
  'nwr/leisure=playground,pitch',
  // Grounds whose sports fields are not open to the public (GROUNDS below), not places themselves.
  'a/amenity=school,university,college,kindergarten',
  'a/landuse=military',
  'a/leisure=golf_course',
];

/** First matching rule wins. `cat` is the gem id in src/config.ts. */
const RULES = [
  { cat: 'market', match: (t) => t.amenity === 'marketplace' },
  { cat: 'library', match: (t) => t.amenity === 'library' || t.amenity === 'public_bookcase' },
  { cat: 'culture', match: (t) => t.tourism === 'museum' || t.amenity === 'theatre' || t.amenity === 'arts_centre' },
  { cat: 'play', match: (t) => t.leisure === 'playground' },
  { cat: 'lookout', match: (t) => t.tourism === 'viewpoint' },
  { cat: 'sport', match: (t) => t.leisure === 'pitch' && t.sport !== 'golf' },
];

/**
 * Sports fields inside these grounds belong to a school, university, barracks or golf club and
 * are not open to the public. Many schools are not mapped, so some such fields remain.
 */
const GROUNDS = (t) =>
  ['school', 'university', 'college', 'kindergarten'].includes(t.amenity) || t.landuse === 'military' || t.leisure === 'golf_course';
const IN_GROUNDS = new Set(['sport']);

/** Not open to the public: playgrounds in gated housing, for example. */
const CLOSED = new Set(['private', 'no', 'customers']);

/**
 * In Quito, many shops are mapped as single market points ("Tienda", "Viveres Angeles", a
 * clothes shop). Market areas are kept; a market point is kept only if it has no `shop` tag
 * and its name says it is a market or fair.
 */
const MARKET_NAME = /mercad|feria/i;
const NOT_MARKET_NAME = /micro ?mercado|mini ?market|supermercado/i;

/** A point this close to an area of the same gem, or two places with one name, are one place. */
const SAME_PLACE_M = 150;

/**
 * Gems whose places this close together count once, whatever their names: lookouts are often
 * mapped several times around one viewpoint ("Panecillo" and "Mirador Panecillo", 35 m apart).
 */
const MERGE_M = { lookout: 100, sport: 50 };
// Sports fields: neighbouring courts of one complex count once (two full-size football pitches
// side by side are about 70 m apart, so they stay two).

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'osm-places.geojson');

const pbf = process.argv[2];
if (!pbf) {
  console.error('usage: node scripts/prepare-osm.mjs /path/to/ecuador-latest.osm.pbf');
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), 'quito-osm-'));
try {
  const run = (...args) => execFileSync('osmium', args, { encoding: 'utf8' });
  const osmDate = run('fileinfo', '-g', 'header.option.osmosis_replication_timestamp', pbf).trim();
  run('extract', '-b', BOX.join(','), '-s', 'smart', '--overwrite', '-o', join(tmp, 'box.osm.pbf'), pbf);
  run('tags-filter', '--overwrite', '-o', join(tmp, 'gems.osm.pbf'), join(tmp, 'box.osm.pbf'), ...FILTERS);
  // Points and areas only: otherwise each closed way is written twice, as a line and an area.
  run('export', '--overwrite', '--geometry-types=point,polygon', '--add-unique-id=type_id', '-x', 'print_record_separator=false',
    '-f', 'geojsonseq', '-o', join(tmp, 'gems.geojsonseq'), join(tmp, 'gems.osm.pbf'));

  const raw = readFileSync(join(tmp, 'gems.geojsonseq'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const grounds = raw
    .filter((f) => f.geometry.type !== 'Point' && GROUNDS(f.properties ?? {}))
    .map((f) => ({ rings: outerRings(f.geometry), box: ringsBox(outerRings(f.geometry)) }));
  const inGrounds = (pt) => grounds.some((g) => inBox(pt, g.box) && g.rings.some((r) => inRing(pt, r)));

  const places = [];
  const dropped = { closed: 0, notBuilt: 0, notMarket: 0, inGrounds: 0, duplicate: 0 };
  for (const f of raw) {
    const t = f.properties ?? {};
    const rule = RULES.find((r) => r.match(t));
    if (!rule) continue;
    if (CLOSED.has(t.access)) {
      dropped.closed++;
      continue;
    }
    if (t.construction) {
      dropped.notBuilt++;
      continue;
    }
    const isArea = f.geometry.type !== 'Point';
    if (IN_GROUNDS.has(rule.cat) && inGrounds(middle(f.geometry))) {
      dropped.inGrounds++;
      continue;
    }
    if (rule.cat === 'market' && !isArea && (t.shop || !MARKET_NAME.test(t.name ?? '') || NOT_MARKET_NAME.test(t.name ?? ''))) {
      dropped.notMarket++;
      continue;
    }
    places.push({ id: f.id, cat: rule.cat, name: (t.name ?? '').trim(), area: isArea, pt: middle(f.geometry), rings: outerRings(f.geometry) });
  }

  // Areas first, then named places, so a duplicate point or an unnamed one is the one dropped.
  places.sort((a, b) => Number(b.area) - Number(a.area) || Number(!!b.name) - Number(!!a.name));
  const kept = [];
  for (const p of places) {
    const same = kept.find(
      (k) =>
        k.cat === p.cat &&
        ((k.area && !p.area && (k.rings.some((r) => inRing(p.pt, r)) || dist(k.pt, p.pt) <= SAME_PLACE_M)) ||
          (p.name && key(p.name) === key(k.name) && dist(k.pt, p.pt) <= SAME_PLACE_M) ||
          (MERGE_M[p.cat] != null && dist(k.pt, p.pt) <= MERGE_M[p.cat])),
    );
    if (same) dropped.duplicate++;
    else kept.push(p);
  }

  const round = (x) => Math.round(x * 1e5) / 1e5;
  const out = {
    type: 'FeatureCollection',
    exported: new Date().toISOString().slice(0, 10),
    osm_data: osmDate,
    attribution: '© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright',
    features: kept
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [round(p.pt[0]), round(p.pt[1])] },
        properties: { id: p.id, cat: p.cat, name: p.name || null },
      })),
  };
  writeFileSync(OUT, JSON.stringify(out) + '\n');

  const counts = Object.fromEntries(RULES.map((r) => [r.cat, kept.filter((p) => p.cat === r.cat).length]));
  console.log(`OSM data of ${osmDate}. Wrote ${OUT}: ${kept.length} places in the box`, counts);
  console.log('dropped:', dropped);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

/* ---------- small geometry helpers (degrees; flat approximation, as in src/geo.ts) ---------- */

function outerRings(g) {
  if (g.type === 'Polygon') return [g.coordinates[0]];
  if (g.type === 'MultiPolygon') return g.coordinates.map((p) => p[0]);
  return [];
}

/** A point for the place: the point itself, or the middle of an area's first outer ring. */
function middle(g) {
  if (g.type === 'Point') return g.coordinates;
  const r = outerRings(g)[0];
  const pts = r.length > 1 ? r.slice(0, -1) : r;
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

function ringsBox(rings) {
  const pts = rings.flat();
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

function inBox([x, y], b) {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

function inRing([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i];
    const [p, q] = ring[j];
    if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c;
  }
  return c;
}

function dist(a, b) {
  return Math.hypot((a[0] - b[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 110574);
}

function key(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
}
