// Hexagon grid and its measures. Pure functions: no DOM, map or network code.
//
// Each hexagon is measured by what lies within walking distance of its center, not by what
// falls inside it: cells are small, and a park across the street should count.

import { cellToBoundary, cellToLatLng, cellToParent, childPosToCell, gridDisk, latLngToCell, polygonToCells } from 'h3-js';
import {
  BIKE_EXISTING,
  BIKE_PIECE_M,
  CELL_RES,
  HEX_RES,
  LEAFY_MIN_NEAR,
  TREE_DATA_OK,
  WALK_M,
  isPlaceGem,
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
import { metroPoints, type BikeProps, type GviProps, type ParkProps, type PlaceCounts, type PlaceProps, type RavineProps } from './measure';
import { pointsByGem, weightedScore, type Points } from './score';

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
  /** Hectares of protected ravine within walking distance. */
  ravineHa: number;
  /** Sum and number of street photo greenness values within walking distance. */
  leafySum: number;
  leafyN: number;
  /** Places within walking distance, per place gem. */
  places: PlaceCounts;
}

export interface Hex {
  id: string;
  center: Point;
  /** Key of the urban parish its center is in. */
  parish: string;
  /** Estimated residents, from census sectors spread over fine cells. */
  pop: number;
  raw: HexRaw;
  /** Index of the barrio its center is in, if barrios were loaded. */
  barrio?: number;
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
  return { parkHa: 0, parks: 0, treeHa: 0, treeBase: 0, bikeKm: 0, metroM: Infinity, ravineHa: 0, leafySum: 0, leafyN: 0, places: {} };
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
  /** Sectors spread evenly over their area, for want of homes (all of them without `homes`). */
  evenSectors: number;
}

/** Called with each fine cell and the residents placed in it, inside the grid or not. */
export type CellSink = (cell: string, residents: number) => void;

/**
 * Homes per fine cell, as stored in the prepared file: for each hexagon (resolution 9), a flat
 * list of [child position, homes, child position, homes, ...] for its resolution 11 cells.
 */
export type HomeCells = Record<string, number[]>;

/** Expands the prepared file into homes per fine cell id. */
export function decodeHomes(cells: HomeCells): Map<string, number> {
  const out = new Map<string, number>();
  for (const [parent, list] of Object.entries(cells)) {
    for (let i = 0; i + 1 < list.length; i += 2) out.set(childPosToCell(list[i], parent, CELL_RES), list[i + 1]);
  }
  return out;
}

/**
 * Spread each sector's residents over its fine cells, then add them up per hexagon. With
 * `homes`, residents go to the cells with census buildings that may be homes, in proportion to
 * how many each has; a sector with none of them in its cells is spread evenly over its area.
 * Without `homes`, every sector is spread evenly. Sectors entirely outside `box` are skipped.
 */
export function spreadPopulation(
  census: FeatureCollection<CensusProps>,
  grid: Set<string>,
  box: BBox,
  onCell?: CellSink,
  homes?: Map<string, number>,
): PopulationResult {
  const byHex = new Map<string, number>();
  let total = 0;
  let insideSectors = 0;
  let evenSectors = 0;
  for (const f of census.features) {
    const pop = Number(f.properties.pobT) || 0;
    if (pop <= 0 || !f.geometry) continue;
    const b = bbox(f.geometry);
    // Skip sectors that cannot touch the area. Saves time on big rural sectors.
    if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) continue;
    const cells = cellsOrMiddle(f.geometry, CELL_RES);
    if (!cells.length) continue;
    const weights = homes ? cells.map((c) => homes.get(c) ?? 0) : null;
    const sum = weights ? weights.reduce((s, w) => s + w, 0) : 0;
    if (!sum) evenSectors++;
    let allInside = true;
    cells.forEach((c, i) => {
      const share = sum ? (pop * weights![i]) / sum : pop / cells.length;
      if (!share) return;
      onCell?.(c, share);
      const h = cellToParent(c, HEX_RES);
      if (grid.has(h)) {
        byHex.set(h, (byHex.get(h) ?? 0) + share);
        total += share;
      } else allInside = false;
    });
    if (allInside) insideSectors += pop;
  }
  return { byHex, total, insideSectors, evenSectors };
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

/** Cover each ravine with fine cells and share its area equally among them, as for parks. */
export function ravineCells(ravines: FeatureCollection<RavineProps>): { pt: Point; ha: number }[] {
  const out: { pt: Point; ha: number }[] = [];
  for (const f of ravines.features) {
    const cells = cellsOrMiddle(f.geometry, CELL_RES);
    const ha = (f.properties.superf_ha || 0) / (cells.length || 1);
    for (const c of cells) out.push({ pt: cellPoint(c), ha });
  }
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

/** The gems, indexed for "everything within walking distance of a point". Built once. */
export interface WalkIndex {
  parks: PointIndex<ParkCell>;
  bikes: PointIndex<BikePiece>;
  doors: Point[];
  /** Each place's gem. */
  places: PointIndex<PlaceProps['cat']>;
  /** Hectares of ravine per fine cell. */
  ravines: PointIndex<number>;
  /** Greenness of each street photo point. */
  gvi: PointIndex<number>;
}

export function walkIndex(d: {
  parks?: FeatureCollection<ParkProps>;
  bikes?: FeatureCollection<BikeProps>;
  metro?: FeatureCollection;
  places?: FeatureCollection<PlaceProps>;
  ravines?: FeatureCollection<RavineProps>;
  gvi?: FeatureCollection<GviProps>;
}): WalkIndex {
  return {
    gvi: new PointIndex(
      (d.gvi?.features ?? []).flatMap((f) => {
        const v = f.properties.greenview;
        return f.geometry?.type === 'Point' && typeof v === 'number' && Number.isFinite(v) ? [{ pt: f.geometry.coordinates, item: v }] : [];
      }),
    ),
    ravines: new PointIndex((d.ravines ? ravineCells(d.ravines) : []).map((c) => ({ pt: c.pt, item: c.ha }))),
    parks: new PointIndex((d.parks ? parkCells(d.parks) : []).map((c) => ({ pt: c.pt, item: c }))),
    bikes: new PointIndex((d.bikes ? bikePieces(d.bikes) : []).map((b) => ({ pt: b.pt, item: b }))),
    doors: metroPoints(d.metro),
    places: new PointIndex(
      (d.places?.features ?? []).flatMap((f) =>
        f.geometry?.type === 'Point' ? [{ pt: f.geometry.coordinates, item: f.properties.cat }] : [],
      ),
    ),
  };
}

/** What lies within walking distance of one point. */
export function measureAt(pt: Point, ix: WalkIndex): HexRaw {
  const r = emptyHexRaw();
  const seen = new Set<number>();
  ix.parks.near(pt, WALK_M, (c) => {
    r.parkHa += c.ha;
    r.treeHa += c.treeHa;
    r.treeBase += c.treeBase;
    seen.add(c.park);
  });
  r.parks = seen.size;
  ix.bikes.near(pt, WALK_M, (b) => (r.bikeKm += b.km));
  for (const d of ix.doors) r.metroM = Math.min(r.metroM, dist(pt, d));
  ix.places.near(pt, WALK_M, (cat) => (r.places[cat] = (r.places[cat] ?? 0) + 1));
  ix.ravines.near(pt, WALK_M, (ha) => (r.ravineHa += ha));
  ix.gvi.near(pt, WALK_M, (v) => {
    r.leafySum += v;
    r.leafyN++;
  });
  return r;
}

/** Measure what lies within walking distance of each hexagon's center. Works in place. */
export function measureHexes(hexes: Hex[], ix: WalkIndex): void {
  for (const h of hexes) h.raw = measureAt(h.center, ix);
}

export interface HexInput {
  parishes: { key: string; geometry: Geometry; box: BBox }[];
  parks?: FeatureCollection<ParkProps>;
  bikes?: FeatureCollection<BikeProps>;
  metro?: FeatureCollection;
  places?: FeatureCollection<PlaceProps>;
  ravines?: FeatureCollection<RavineProps>;
  gvi?: FeatureCollection<GviProps>;
  census: FeatureCollection<CensusProps>;
  /** Homes per fine cell, from the prepared file. Without it, sectors are spread evenly. */
  homes?: HomeCells;
}

export interface HexModel {
  hexes: Hex[];
  stats: {
    /** Residents placed in grid hexagons. */
    population: number;
    /** Sum of `pobT` of the census sectors lying wholly inside the grid. */
    insideSectors: number;
    /** Census sectors spread evenly over their area rather than over homes. */
    evenSectors: number;
  };
}

export interface HexOptions {
  /** A ready index, when the caller shares it with barrio mode. */
  index?: WalkIndex;
  /** Receives every fine cell's residents (see spreadPopulation). */
  onCell?: CellSink;
  /** Area whose census sectors are spread. Defaults to the parishes' box. */
  box?: BBox;
}

/** Everything that does not depend on the sliders. Run once after loading. */
export function buildHexModel(d: HexInput, o: HexOptions = {}): HexModel {
  const hexes = makeGrid(d.parishes);
  const ids = new Set(hexes.map((h) => h.id));
  const box = o.box ?? unionBox(d.parishes.map((p) => p.box));
  const pop = spreadPopulation(d.census, ids, box, o.onCell, d.homes ? decodeHomes(d.homes) : undefined);
  for (const h of hexes) h.pop = pop.byHex.get(h.id) ?? 0;
  measureHexes(hexes, o.index ?? walkIndex(d));
  return { hexes, stats: { population: pop.total, insideSectors: pop.insideSectors, evenSectors: pop.evenSectors } };
}

/* ---------- scoring (redone when a slider moves) ---------- */

/**
 * The number a gem is ranked on, for one hexagon (or a barrio, measured the same way), or null
 * if the gem has no data there.
 */
export function hexValue(h: { raw: HexRaw }, id: GemId, t: Tuning): number | null {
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
    case 'ravine':
      return r.ravineHa;
    case 'leafy':
      return r.leafyN >= LEAFY_MIN_NEAR ? r.leafySum / r.leafyN : null;
  }
  // A place gem: places within walking distance.
  return isPlaceGem(id) ? (r.places[id] ?? 0) : 0;
}

export interface HexScored {
  hex: Hex;
  /** False when too few people live there: no points, no score, not compared. */
  scored: boolean;
  points: Points | null;
  /** Weighted average of the points with data, or null if not scored, every weight is 0 or no weighted gem has data. */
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
  const scored = hexes.filter((h) => h.pop >= t.minResidents);
  const pts = pointsByGem(scored, gems, (h, g) => hexValue(h, g, t));
  const index = new Map(scored.map((h, i) => [h.id, i]));
  const all = hexes.map((hex): HexScored => {
    const i = index.get(hex.id);
    if (i == null) return { hex, scored: false, points: null, score: null };
    return { hex, scored: true, points: pts[i], score: weightedScore(gems, w, pts[i]) };
  });
  const order = all.filter((x) => x.score != null).sort((a, b) => b.score! - a.score!);
  return { all, order };
}

/* ---------- areas: neighboring hexagons near the top ---------- */

export interface Area {
  /** Hexagon ids in the area. */
  ids: string[];
  /** Average score of its hexagons. */
  score: number;
  best: HexScored;
  /** Parish key all of its hexagons are in. */
  parish: string;
  /** Index of the barrio its best hexagon is in, or -1 if none. */
  barrio: number;
  pop: number;
  box: BBox;
}

/**
 * Takes the top `share` of scored hexagons (and any tied with the last one), joins those that
 * touch and share a parish into areas, and returns the best `limit` areas by average score.
 * Keeping each area inside one parish stops neighbouring groups merging into one huge area,
 * and keeps its best hexagon (which names it) in the parish it is listed under.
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
    const parish = top.get(start)!.hex.parish;
    const group: HexScored[] = [];
    const queue = [start];
    done.add(start);
    while (queue.length) {
      const id = queue.pop()!;
      group.push(top.get(id)!);
      for (const n of gridDisk(id, 1)) {
        if (top.has(n) && !done.has(n) && top.get(n)!.hex.parish === parish) {
          done.add(n);
          queue.push(n);
        }
      }
    }
    const best = group.reduce((a, b) => (b.score! > a.score! ? b : a));
    areas.push({
      ids: group.map((x) => x.hex.id),
      score: group.reduce((s, x) => s + x.score!, 0) / group.length,
      best,
      parish,
      barrio: best.hex.barrio ?? -1,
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

