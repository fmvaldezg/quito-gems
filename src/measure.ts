// Raw city data -> numbers per parish. Pure functions: no DOM, map or network code.

import {
  BIKE_EXISTING,
  BIKE_PIECE_M,
  METRO_GRID_N,
  TREE_DATA_OK,
  WALK_M,
  type Basis,
  type GemId,
} from './config';
import {
  bbox,
  dist,
  gridInside,
  inBox,
  inside,
  linePieces,
  lines,
  type BBox,
  type FeatureCollection,
  type Geometry,
  type Point,
} from './geo';

export interface ParishProps {
  dpa_despar: string;
  pob_t: number;
  superf_ha: number;
}
export interface ParkProps {
  nombre?: string | null;
  tipo?: string | null;
  area_ha?: number | null;
  m2_arbolado?: number | null;
  estado_dato?: string | null;
  parroquia?: string | null;
}
export interface BikeProps {
  est_actual?: string | null;
  vias?: string | null;
  tipologia?: string | null;
}

export interface CityData {
  parishes: FeatureCollection<ParishProps>;
  parks?: FeatureCollection<ParkProps>;
  bikes?: FeatureCollection<BikeProps>;
  metro?: FeatureCollection;
}

export interface Raw {
  parkHa: number;
  parks: number;
  treeHa: number;
  /** Park area (ha) of parks with tree data: the denominator for tree cover. */
  treeBase: number;
  bikeKm: number;
  /** Share (0..1) of the parish within walking distance of a Metro entrance. */
  metro: number;
}

export interface Parish {
  key: string;
  name: string;
  pop: number;
  km2: number;
  geometry: Geometry;
  box: BBox;
  /** A point inside the parish, near its middle, for labels and pins. */
  center: Point;
  raw: Raw;
}

/** Name key for joining: uppercase, accents removed, trimmed. */
export function nameKey(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim();
}

/** "CENTRO HISTORICO" -> "Centro Historico", keeping "de", "del", "la" lowercase mid-name. */
export function titleCase(s: unknown): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase())
    .replace(/ (Del|De|La) (?=\S)/g, (_m, w: string) => ' ' + w.toLowerCase() + ' ');
}

export type Locator = (pt: Point) => Parish | undefined;

/** Returns a function that finds the parish containing a point, if any. */
export function locator(parishes: Parish[]): Locator {
  return (pt) => parishes.find((p) => inBox(pt, p.box) && inside(pt, p.geometry));
}

export function emptyRaw(): Raw {
  return { parkHa: 0, parks: 0, treeHa: 0, treeBase: 0, bikeKm: 0, metro: 0 };
}

export function makeParishes(fc: FeatureCollection<ParishProps>): Parish[] {
  return fc.features
    .filter((f) => f.geometry)
    .map((f) => {
      const g = f.geometry as Geometry;
      const box = bbox(g);
      return {
        key: nameKey(f.properties.dpa_despar),
        name: titleCase(f.properties.dpa_despar),
        pop: Number(f.properties.pob_t) || 0,
        km2: (Number(f.properties.superf_ha) || 0) / 100,
        geometry: g,
        box,
        center: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] as Point,
        raw: emptyRaw(),
      };
    });
}

/** Parks are joined by the city's `parroquia` name, not by location. Parks in rural parishes match nothing. */
export function addParks(parishes: Parish[], fc: FeatureCollection<ParkProps>): void {
  const byKey = new Map(parishes.map((p) => [p.key, p]));
  for (const { properties: a } of fc.features) {
    const p = byKey.get(nameKey(a.parroquia));
    if (!p) continue;
    const ha = a.area_ha || 0;
    p.raw.parks++;
    p.raw.parkHa += ha;
    if (a.estado_dato === TREE_DATA_OK) {
      p.raw.treeHa += (a.m2_arbolado || 0) / 1e4;
      p.raw.treeBase += ha;
    }
  }
}

/** Only existing lanes. Each lane is cut into short pieces, assigned to a parish by the piece's midpoint. */
export function addBikes(parishes: Parish[], fc: FeatureCollection<BikeProps>, find = locator(parishes)): void {
  for (const f of fc.features) {
    if (f.properties.est_actual !== BIKE_EXISTING) continue;
    for (const l of lines(f.geometry)) {
      for (const piece of linePieces(l, BIKE_PIECE_M)) {
        const p = find(piece.mid);
        if (p) p.raw.bikeKm += piece.meters / 1000;
      }
    }
  }
}

/** Metro entrance coordinates, skipping the ones with no geometry. */
export function metroPoints(fc: FeatureCollection | undefined): Point[] {
  if (!fc) return [];
  return fc.features.flatMap((f) => (f.geometry?.type === 'Point' ? [f.geometry.coordinates] : []));
}

/**
 * Samples a grid over each parish. Sets the share of sample points within walking distance
 * of an entrance, and a central point inside the parish (the sample closest to their mean).
 */
export function addMetroAndCenters(parishes: Parish[], doors: Point[]): void {
  for (const p of parishes) {
    const pts = gridInside(p.geometry, p.box, METRO_GRID_N);
    if (!pts.length) {
      p.raw.metro = 0;
      continue;
    }
    p.raw.metro = pts.filter((q) => doors.some((m) => dist(q, m) <= WALK_M)).length / pts.length;
    const c: Point = [
      pts.reduce((s, q) => s + q[0], 0) / pts.length,
      pts.reduce((s, q) => s + q[1], 0) / pts.length,
    ];
    p.center = pts.reduce((b, q) => (dist(q, c) < dist(b, c) ? q : b), pts[0]);
  }
}

/** Measure every parish. Missing optional sources leave their numbers at 0. */
export function measure(d: CityData): { parishes: Parish[]; find: Locator } {
  const parishes = makeParishes(d.parishes);
  const find = locator(parishes);
  if (d.parks) addParks(parishes, d.parks);
  if (d.bikes) addBikes(parishes, d.bikes, find);
  addMetroAndCenters(parishes, metroPoints(d.metro));
  return { parishes, find };
}

/** The number a gem is ranked on, for one parish. */
export function value(p: Parish, id: GemId, basis: Basis): number {
  const r = p.raw;
  const byArea = basis === 'area';
  // Per km², or per 10,000 residents. A zero denominator gives 0 rather than Infinity or NaN.
  const per = (x: number) => {
    if (byArea) return p.km2 > 0 ? x / p.km2 : 0;
    return p.pop > 0 ? (x * 1e4) / p.pop : 0;
  };
  switch (id) {
    case 'space':
      // Hectares per km² is the same number as a percentage. By residents, ha x 10,000 / people is m² per person.
      return per(r.parkHa);
    case 'near':
      return per(r.parks);
    case 'tree':
      return r.treeBase ? (r.treeHa / r.treeBase) * 100 : 0;
    case 'bike':
      return per(r.bikeKm);
    case 'metro':
      return r.metro * 100;
  }
}
