// Barrios: names, measures and ranking. Pure functions: no DOM, map or network code.
//
// A barrio is measured the way a hexagon is, by what lies within walking distance, but from
// many points: the centers of the resolution 10 cells where its residents live, each weighted
// by how many live there. So a barrio's value is what its average resident can reach, and
// empty slopes inside a big barrio do not count.

import { cellToParent } from 'h3-js';
import { BARRIO_SAMPLE_RES, CELL_RES, type GemId, type Tuning, type Weights } from './config';
import { bbox, dist, inBox, inside, type BBox, type FeatureCollection, type Geometry, type Point } from './geo';
import { cellPoint, cellsOrMiddle, emptyHexRaw, hexValue, measureAt, type HexRaw, type WalkIndex } from './hex';
import { nameKey, titleCase } from './measure';
import { pointsByGem, weightedScore, type Points } from './score';

/** Fields of public/data/barrios.geojson, written by scripts/prepare-barrios.sh. */
export interface BarrioProps {
  id?: string | null;
  nombre?: string | null;
  /** The urban parish holding most of the barrio. */
  parroquia?: string | null;
  area_ha?: number | null;
}

/**
 * Tells apart barrios with the same name in the same parish: where each lies relative to the
 * others, or a number in ID order when more than two share a name. Words are in ui/text.ts.
 */
export type Side = 'north' | 'south' | 'east' | 'west' | number;

export interface Barrio {
  id: string;
  /** Display name, or null for the city's "SIN NOMBRE n" barrios. */
  name: string | null;
  /** Set only when another barrio in the same parish has the same name. */
  side: Side | null;
  /** Parish key, as in measure.ts. */
  parish: string;
  km2: number;
  geometry: Geometry;
  box: BBox;
  /** A point inside, for pins. Set from the measures; the box center until then. */
  center: Point;
  /** Estimated residents. */
  pop: number;
  /** Resident-weighted averages of what lies within walking distance. */
  raw: HexRaw;
}

/** "STA.ROSA" -> "Sta.Rosa", "10 DE JUNIO" -> "10 de Junio". Null for unnamed barrios. */
export function barrioName(s: unknown): string | null {
  const n = String(s ?? '').trim();
  if (!n || /^SIN NOMBRE\b/i.test(n)) return null;
  return titleCase(n).replace(/([.\-/(])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
}

/** Barrios from the prepared file, not yet measured. Rows without a shape are skipped. */
export function makeBarrios(fc: FeatureCollection<BarrioProps>): Barrio[] {
  const barrios = fc.features
    .filter((f) => f.geometry)
    .map((f, i): Barrio => {
      const g = f.geometry as Geometry;
      const box = bbox(g);
      const a = f.properties;
      return {
        id: String(a.id ?? i),
        name: barrioName(a.nombre),
        side: null,
        parish: nameKey(a.parroquia),
        km2: (Number(a.area_ha) || 0) / 100,
        geometry: g,
        box,
        center: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] as Point,
        pop: 0,
        raw: emptyHexRaw(),
      };
    });
  markSides(barrios);
  return barrios;
}

/**
 * Sets `side` on barrios sharing a name within a parish. A pair is split north/south or
 * east/west, whichever way their box centers are further apart. Works in place.
 */
export function markSides(barrios: Barrio[]): void {
  const groups = new Map<string, Barrio[]>();
  for (const b of barrios) {
    if (!b.name) continue;
    const k = b.parish + '|' + nameKey(b.name);
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    if (g.length > 2) {
      [...g].sort((a, b) => a.id.localeCompare(b.id)).forEach((b, i) => (b.side = i + 1));
      continue;
    }
    const [a, b] = g;
    const mid = (x: Barrio): Point => [(x.box[0] + x.box[2]) / 2, (x.box[1] + x.box[3]) / 2];
    const [pa, pb] = [mid(a), mid(b)];
    const dx = dist(pa, [pb[0], pa[1]]);
    const dy = dist(pa, [pa[0], pb[1]]);
    if (dy >= dx) [a.side, b.side] = pa[1] > pb[1] ? ['north', 'south'] : ['south', 'north'];
    else [a.side, b.side] = pa[0] > pb[0] ? ['east', 'west'] : ['west', 'east'];
  }
}

/* ---------- measures (run once, in the worker) ---------- */

export interface BarrioCells {
  /** Fine cells of each barrio, by barrio index. */
  cells: string[][];
  /** Barrio index of each fine cell. */
  owner: Map<string, number>;
}

/** Cover each barrio with fine cells. Barrios do not overlap; if two claim a cell, the first keeps it. */
export function barrioCells(shapes: (Geometry | null)[]): BarrioCells {
  const owner = new Map<string, number>();
  const cells = shapes.map((g, i) => {
    const own = cellsOrMiddle(g, CELL_RES).filter((c) => !owner.has(c));
    for (const c of own) owner.set(c, i);
    return own;
  });
  return { cells, owner };
}

export interface BarrioMeasure {
  pop: number;
  raw: HexRaw;
  /** The barrio's cell nearest the middle of its cells, or null if it has none. */
  center: Point | null;
}

/** Weighted average of measures. Tree cover stays a ratio of the averaged areas. */
export function averageRaw(items: [HexRaw, number][]): HexRaw {
  const out = emptyHexRaw();
  const total = items.reduce((s, [, w]) => s + w, 0);
  if (!total) return out;
  out.metroM = 0;
  for (const [r, w] of items) {
    const k = w / total;
    out.parkHa += r.parkHa * k;
    out.parks += r.parks * k;
    out.treeHa += r.treeHa * k;
    out.treeBase += r.treeBase * k;
    out.bikeKm += r.bikeKm * k;
    out.metroM += r.metroM * k; // Infinity if there is no entrance at all
    out.ravineHa += r.ravineHa * k;
    out.leafySum += r.leafySum * k;
    out.leafyN += r.leafyN * k;
    for (const [cat, n] of Object.entries(r.places) as [keyof HexRaw['places'], number][]) {
      out.places[cat] = (out.places[cat] ?? 0) + n * k;
    }
  }
  return out;
}

/**
 * Measures each barrio from the points where its residents live. `popByCell` holds the
 * residents of each fine cell. A barrio where nobody lives is averaged evenly over its area,
 * only so its details can be shown: it gets no score.
 */
export function measureBarrios(bc: BarrioCells, popByCell: Map<string, number>, ix: WalkIndex): BarrioMeasure[] {
  const cache = new Map<string, HexRaw>();
  const at = (id: string) => {
    let r = cache.get(id);
    if (!r) cache.set(id, (r = measureAt(cellPoint(id), ix)));
    return r;
  };
  return bc.cells.map((cells) => {
    const weights = new Map<string, number>();
    const add = (c: string, w: number) => {
      const p = cellToParent(c, BARRIO_SAMPLE_RES);
      weights.set(p, (weights.get(p) ?? 0) + w);
    };
    let pop = 0;
    for (const c of cells) {
      const n = popByCell.get(c) ?? 0;
      pop += n;
      if (n > 0) add(c, n);
    }
    if (!pop) for (const c of cells) add(c, 1);
    return {
      pop,
      raw: averageRaw([...weights].map(([id, w]): [HexRaw, number] => [at(id), w])),
      center: middleCell(cells),
    };
  });
}

function middleCell(cells: string[]): Point | null {
  if (!cells.length) return null;
  const pts = cells.map(cellPoint);
  const m: Point = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  return pts.reduce((b, p) => (dist(p, m) < dist(b, m) ? p : b));
}

/** Copies the worker's measures onto the barrios, in the same order. */
export function applyMeasures(barrios: Barrio[], m: BarrioMeasure[]): void {
  barrios.forEach((b, i) => {
    const x = m[i];
    if (!x) return;
    b.pop = x.pop;
    b.raw = x.raw;
    if (x.center) b.center = x.center;
  });
}

/* ---------- scoring (redone when a slider moves) ---------- */

export interface BarrioScored {
  barrio: Barrio;
  /** False when too few people live there: no points, no score, not compared. */
  scored: boolean;
  points: Points | null;
  score: number | null;
}

export interface BarrioRanking {
  /** One entry per barrio, in input order. */
  all: BarrioScored[];
  /** Scored barrios, best first. Empty when every weight is 0. */
  order: BarrioScored[];
}

/** Same points and weighting as hexagon mode, comparing only the barrios where people live. */
export function rankBarrios(barrios: Barrio[], gems: GemId[], w: Weights, t: Tuning): BarrioRanking {
  const scored = barrios.filter((b) => b.pop >= t.barrioMinResidents);
  const pts = pointsByGem(scored, gems, (b, g) => hexValue(b, g, t));
  const index = new Map(scored.map((b, i) => [b, i]));
  const all = barrios.map((barrio): BarrioScored => {
    const i = index.get(barrio);
    if (i == null) return { barrio, scored: false, points: null, score: null };
    return { barrio, scored: true, points: pts[i], score: weightedScore(gems, w, pts[i]) };
  });
  const order = all.filter((x) => x.score != null).sort((a, b) => b.score! - a.score! || a.barrio.id.localeCompare(b.barrio.id));
  return { all, order };
}

/** The barrio containing a point, if any. */
export function barrioAt(barrios: Barrio[], pt: Point): Barrio | undefined {
  return barrios.find((b) => inBox(pt, b.box) && inside(pt, b.geometry));
}

/** True if the search text is in the label, ignoring case and accents. */
export function matchesSearch(label: string, query: string): boolean {
  const q = nameKey(query);
  return !q || nameKey(label).includes(q);
}
