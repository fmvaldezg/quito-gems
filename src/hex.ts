// Hexagon grid and its measures. Pure functions: no DOM, map or network code.
//
// Each hexagon is measured by what lies within walking distance of its center, not by what
// falls inside it: cells are small, and a park across the street should count.

import { cellToBoundary, cellToLatLng, cellToParent, gridDisk, latLngToCell, polygonToCells } from 'h3-js';
import {
  BIKE_EXISTING,
  BIKE_PIECE_M,
  CELL_RES,
  HEX_RES,
  TREE_DATA_OK,
  WALK_M,
  type GemId,
  type Tuning,
  type Weights,
} from './config';
import {
  dist,
  linePieces,
  lines,
  M_PER_DEG_LAT,
  M_PER_DEG_LNG,
  polygons,
  unionBox,
  bbox,
  type BBox,
  type FeatureCollection,
  type Geometry,
  type Point,
} from './geo';
import { metroPoints, type BikeProps, type ParkProps } from './measure';
import { points } from './score';

export interface CensusProps {
  pobT?: number | null;
}

export interface HexRaw {
  /** Hectares of park within walking distance. */
  parkHa: number;
  /** Parks with any part within walking distance. */
  parks: number;
  treeHa: number;
  /** Park hectares with tree data, the denominator for tree cover. */
  treeBase: number;
  /** Km of existing bike lane within walking distance. */
  bikeKm: number;
  /** Metres to the nearest Metro entrance, straight line. Infinity if there is none. */
  metroM: number;
}

export interface Hex {
  id: string;
  center: Point;
  /** Key of the urban parish its center is in. */
  parish: string;
  /** Estimated residents, from census sectors spread over fine cells. */
  pop: number;
  raw: HexRaw;
}

/* ---------- cells ---------- */

export function cellPoint(id: string): Point {
  const [lat, lng] = cellToLatLng(id);
  return [lng, lat];
}

/** Hexagon outline as a GeoJSON polygon ring. */
export function hexRing(id: string): Point[] {
  return cellToBoundary(id, true) as Point[];
}

/** Cells whose center lies in the shape. */
export function cellsOf(g: Geometry | null | undefined, res: number): string[] {
  const out = new Set<string>();
  for (const poly of polygons(g)) for (const c of polygonToCells(poly, res, true)) out.add(c);
  return [...out];
}

/** Average of the outer ring's vertices: a middle point for shapes too small to hold a cell center. */
export function middle(g: Geometry | null | undefined): Point | null {
  const ring = polygons(g)[0]?.[0];
  if (!ring?.length) return null;
  const pts = ring.length > 1 && ring[0][0] === ring.at(-1)![0] && ring[0][1] === ring.at(-1)![1] ? ring.slice(0, -1) : ring;
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

/** Cells of a shape, or one cell at its middle if it is too small to contain a cell center. */
export function cellsOrMiddle(g: Geometry | null | undefined, res: number): string[] {
  const cells = cellsOf(g, res);
  if (cells.length) return cells;
  const m = middle(g);
  return m ? [latLngToCell(m[1], m[0], res)] : [];
}

/* ---------- a simple spatial index for "everything within r metres" ---------- */

export class PointIndex<T> {
  private buckets = new Map<string, { pt: Point; item: T }[]>();
  constructor(
    items: Iterable<{ pt: Point; item: T }>,
    private size = 0.008, // degrees, about 890 m
  ) {
    for (const it of items) {
      const k = this.key(Math.floor(it.pt[0] / size), Math.floor(it.pt[1] / size));
      let b = this.buckets.get(k);
      if (!b) this.buckets.set(k, (b = []));
      b.push(it);
    }
  }
  private key(i: number, j: number) {
    return i + ',' + j;
  }
  /** Calls `fn` for each item within `r` metres of `pt`. */
  near(pt: Point, r: number, fn: (item: T, meters: number) => void): void {
    const dx = r / (M_PER_DEG_LNG * Math.cos((pt[1] * Math.PI) / 180));
    const dy = r / M_PER_DEG_LAT;
    const s = this.size;
    for (let i = Math.floor((pt[0] - dx) / s); i <= Math.floor((pt[0] + dx) / s); i++) {
      for (let j = Math.floor((pt[1] - dy) / s); j <= Math.floor((pt[1] + dy) / s); j++) {
        for (const it of this.buckets.get(this.key(i, j)) ?? []) {
          const d = dist(pt, it.pt);
          if (d <= r) fn(it.item, d);
        }
      }
    }
  }
}

/* ---------- building the model ---------- */

export function emptyHexRaw(): HexRaw {
  return { parkHa: 0, parks: 0, treeHa: 0, treeBase: 0, bikeKm: 0, metroM: Infinity };
}

/** Hexagons whose centers fall in the parishes. A hexagon belongs to the first parish that claims it. */
export function makeGrid(parishes: { key: string; geometry: Geometry }[]): Hex[] {
  const seen = new Set<string>();
  const out: Hex[] = [];
  for (const p of parishes) {
    for (const id of cellsOf(p.geometry, HEX_RES)) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, center: cellPoint(id), parish: p.key, pop: 0, raw: emptyHexRaw() });
    }
  }
  return out;
}

export interface PopulationResult {
  /** Residents per hexagon id (grid hexagons only). */
  byHex: Map<string, number>;
  /** Residents placed in grid hexagons. */
  total: number;
  /** Sum of `pobT` of the sectors lying wholly inside the grid. */
  insideSectors: number;
}

/** Spread each sector's residents evenly over its fine cells, then add them up per hexagon. */
export function spreadPopulation(census: FeatureCollection<CensusProps>, grid: Set<string>, gridBox: BBox): PopulationResult {
  const byHex = new Map<string, number>();
  let total = 0;
  let insideSectors = 0;
  for (const f of census.features) {
    const pop = Number(f.properties.pobT) || 0;
    if (pop <= 0 || !f.geometry) continue;
    const b = bbox(f.geometry);
    // Skip sectors that cannot touch the grid. Saves time on big rural sectors.
    if (b[0] > gridBox[2] || b[2] < gridBox[0] || b[1] > gridBox[3] || b[3] < gridBox[1]) continue;
    const cells = cellsOrMiddle(f.geometry, CELL_RES);
    if (!cells.length) continue;
    const share = pop / cells.length;
    let allInside = true;
    for (const c of cells) {
      const h = cellToParent(c, HEX_RES);
      if (grid.has(h)) {
        byHex.set(h, (byHex.get(h) ?? 0) + share);
        total += share;
      } else allInside = false;
    }
    if (allInside) insideSectors += pop;
  }
  return { byHex, total, insideSectors };
}

export interface ParkCell {
  pt: Point;
  park: number;
  ha: number;
  treeHa: number;
  treeBase: number;
}

/** Cover each park with fine cells and share its area (and tree area) equally among them. */
export function parkCells(parks: FeatureCollection<ParkProps>): ParkCell[] {
  const out: ParkCell[] = [];
  parks.features.forEach((f, park) => {
    const cells = cellsOrMiddle(f.geometry, CELL_RES);
    if (!cells.length) return;
    const a = f.properties;
    const n = cells.length;
    const ha = (a.area_ha || 0) / n;
    const withData = a.estado_dato === TREE_DATA_OK;
    const treeHa = withData ? (a.m2_arbolado || 0) / 1e4 / n : 0;
    const treeBase = withData ? ha : 0;
    for (const c of cells) out.push({ pt: cellPoint(c), park, ha, treeHa, treeBase });
  });
  return out;
}

export interface BikePiece {
  pt: Point;
  km: number;
}

export function bikePieces(bikes: FeatureCollection<BikeProps>): BikePiece[] {
  const out: BikePiece[] = [];
  for (const f of bikes.features) {
    if (f.properties.est_actual !== BIKE_EXISTING) continue;
    for (const l of lines(f.geometry)) for (const p of linePieces(l, BIKE_PIECE_M)) out.push({ pt: p.mid, km: p.meters / 1000 });
  }
  return out;
}

/** Measure what lies within walking distance of each hexagon's center. Works in place. */
export function measureHexes(hexes: Hex[], parks: ParkCell[], bikes: BikePiece[], doors: Point[]): void {
  const parkIndex = new PointIndex(parks.map((c) => ({ pt: c.pt, item: c })));
  const bikeIndex = new PointIndex(bikes.map((b) => ({ pt: b.pt, item: b })));
  for (const h of hexes) {
    const r = h.raw;
    const seen = new Set<number>();
    parkIndex.near(h.center, WALK_M, (c) => {
      r.parkHa += c.ha;
      r.treeHa += c.treeHa;
      r.treeBase += c.treeBase;
      seen.add(c.park);
    });
    r.parks = seen.size;
    bikeIndex.near(h.center, WALK_M, (b) => (r.bikeKm += b.km));
    for (const d of doors) r.metroM = Math.min(r.metroM, dist(h.center, d));
  }
}

export interface HexInput {
  parishes: { key: string; geometry: Geometry; box: BBox }[];
  parks?: FeatureCollection<ParkProps>;
  bikes?: FeatureCollection<BikeProps>;
  metro?: FeatureCollection;
  census: FeatureCollection<CensusProps>;
}

export interface HexModel {
  hexes: Hex[];
  stats: {
    /** Residents placed in grid hexagons. */
    population: number;
    /** Sum of `pobT` of the census sectors lying wholly inside the grid. */
    insideSectors: number;
  };
}

/** Everything that does not depend on the sliders. Run once after loading. */
export function buildHexModel(d: HexInput): HexModel {
  const hexes = makeGrid(d.parishes);
  const ids = new Set(hexes.map((h) => h.id));
  const pop = spreadPopulation(d.census, ids, unionBox(d.parishes.map((p) => p.box)));
  for (const h of hexes) h.pop = pop.byHex.get(h.id) ?? 0;
  measureHexes(
    hexes,
    d.parks ? parkCells(d.parks) : [],
    d.bikes ? bikePieces(d.bikes) : [],
    metroPoints(d.metro),
  );
  return { hexes, stats: { population: pop.total, insideSectors: pop.insideSectors } };
}

/* ---------- scoring (redone when a slider moves) ---------- */

/** The number a gem is ranked on, for one hexagon. */
export function hexValue(h: Hex, id: GemId, t: Tuning): number {
  const r = h.raw;
  switch (id) {
    case 'space':
      return r.parkHa;
    case 'near':
      return r.parks;
    case 'tree':
      return r.treeBase ? (r.treeHa / r.treeBase) * 100 : 0;
    case 'bike':
      return r.bikeKm;
    case 'metro':
      return Math.max(0, t.metroFullM - r.metroM);
  }
}

export interface HexScored {
  hex: Hex;
  /** False when too few people live there: no points, no score, not compared. */
  scored: boolean;
  points: Record<GemId, number> | null;
  /** Weighted average of the points, or null if not scored or every weight is 0. */
  score: number | null;
}

export interface HexRanking {
  /** One entry per hexagon, in grid order. */
  all: HexScored[];
  /** Scored hexagons, best first. Empty when every weight is 0. */
  order: HexScored[];
}

/** Same points and weighting as parish mode, comparing only the hexagons where people live. */
export function rankHexes(hexes: Hex[], gems: GemId[], w: Weights, t: Tuning): HexRanking {
  const total = gems.reduce((s, g) => s + (w[g] || 0), 0);
  const scored = hexes.filter((h) => h.pop >= t.minResidents);
  const byGem = new Map(gems.map((g) => [g, points(scored.map((h) => hexValue(h, g, t)))]));
  const index = new Map(scored.map((h, i) => [h.id, i]));
  const all = hexes.map((hex): HexScored => {
    const i = index.get(hex.id);
    if (i == null) return { hex, scored: false, points: null, score: null };
    const pts = Object.fromEntries(gems.map((g) => [g, byGem.get(g)![i]])) as Record<GemId, number>;
    const score = total ? gems.reduce((s, g) => s + (w[g] || 0) * pts[g], 0) / total : null;
    return { hex, scored: true, points: pts, score };
  });
  const order = total ? all.filter((x) => x.score != null).sort((a, b) => b.score! - a.score!) : [];
  return { all, order };
}

/* ---------- areas: neighboring hexagons near the top ---------- */

export interface Area {
  /** Hexagon ids in the area. */
  ids: string[];
  /** Average score of its hexagons. */
  score: number;
  best: HexScored;
  /** Parish key most of its hexagons are in. */
  parish: string;
  pop: number;
  box: BBox;
}

/**
 * Takes the top `share` of scored hexagons (and any tied with the last one), joins those that
 * touch into areas, and returns the best `limit` areas by average score.
 * Unscored hexagons and hexagons scoring 0 never form part of an area.
 */
export function findAreas(order: HexScored[], share: number, limit: number): Area[] {
  const ranked = order.filter((x) => x.score != null && x.score > 0);
  if (!ranked.length) return [];
  const k = Math.max(1, Math.ceil(order.length * share));
  const cut = ranked[Math.min(k, ranked.length) - 1].score!;
  const top = new Map(ranked.filter((x) => x.score! >= cut).map((x) => [x.hex.id, x]));

  const done = new Set<string>();
  const areas: Area[] = [];
  for (const start of top.keys()) {
    if (done.has(start)) continue;
    const group: HexScored[] = [];
    const queue = [start];
    done.add(start);
    while (queue.length) {
      const id = queue.pop()!;
      group.push(top.get(id)!);
      for (const n of gridDisk(id, 1)) {
        if (top.has(n) && !done.has(n)) {
          done.add(n);
          queue.push(n);
        }
      }
    }
    const count = new Map<string, number>();
    for (const x of group) count.set(x.hex.parish, (count.get(x.hex.parish) ?? 0) + 1);
    const best = group.reduce((a, b) => (b.score! > a.score! ? b : a));
    const parish = [...count].reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] === best.hex.parish) ? b : a))[0];
    areas.push({
      ids: group.map((x) => x.hex.id),
      score: group.reduce((s, x) => s + x.score!, 0) / group.length,
      best,
      parish,
      pop: group.reduce((s, x) => s + x.hex.pop, 0),
      box: unionBox(group.map((x) => hexBox(x.hex.id))),
    });
  }
  return areas.sort((a, b) => b.score - a.score || b.ids.length - a.ids.length).slice(0, limit);
}

export function hexBox(id: string): BBox {
  const ring = hexRing(id);
  return [
    Math.min(...ring.map((p) => p[0])),
    Math.min(...ring.map((p) => p[1])),
    Math.max(...ring.map((p) => p[0])),
    Math.max(...ring.map((p) => p[1])),
  ];
}

/** The grid hexagon containing a point, if any. */
export function hexAt(pt: Point, ids: Set<string>): string | null {
  const id = latLngToCell(pt[1], pt[0], HEX_RES);
  return ids.has(id) ? id : null;
}

