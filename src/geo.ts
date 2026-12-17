// Small geometry helpers. Coordinates are [longitude, latitude] in degrees.
// Distances use a flat approximation, which is accurate enough at city scale near the equator.

export type Point = [number, number];
export type Ring = Point[];
export type PolygonCoords = Ring[]; // outer ring, then holes
export type BBox = [number, number, number, number]; // west, south, east, north

export type Geometry =
  | { type: 'Point'; coordinates: Point }
  | { type: 'LineString'; coordinates: Point[] }
  | { type: 'MultiLineString'; coordinates: Point[][] }
  | { type: 'Polygon'; coordinates: PolygonCoords }
  | { type: 'MultiPolygon'; coordinates: PolygonCoords[] };

export interface Feature<P = Record<string, unknown>> {
  type: 'Feature';
  geometry: Geometry | null;
  properties: P;
}

export interface FeatureCollection<P = Record<string, unknown>> {
  type: 'FeatureCollection';
  features: Feature<P>[];
}

export const M_PER_DEG_LAT = 110574;
export const M_PER_DEG_LNG = 111320;

/** Straight-line distance in metres. */
export function dist(a: Point, b: Point): number {
  return Math.hypot(
    (a[0] - b[0]) * M_PER_DEG_LNG * Math.cos((a[1] * Math.PI) / 180),
    (a[1] - b[1]) * M_PER_DEG_LAT,
  );
}

export function polygons(g: Geometry | null | undefined): PolygonCoords[] {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

export function lines(g: Geometry | null | undefined): Point[][] {
  if (!g) return [];
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString') return g.coordinates;
  return [];
}

/** Ray casting. Points exactly on an edge may fall either way. */
export function inRing([x, y]: Point, ring: Ring): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i];
    const [p, q] = ring[j];
    if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c;
  }
  return c;
}

/** True if the point is inside any polygon of the geometry and not in one of its holes. */
export function inside(pt: Point, g: Geometry | null | undefined): boolean {
  return polygons(g).some((p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h)));
}

const EMPTY_BOX: BBox = [180, 90, -180, -90];

export function bbox(g: Geometry | null | undefined): BBox {
  let a: BBox = [...EMPTY_BOX];
  for (const p of polygons(g)) {
    for (const [x, y] of p[0]) {
      a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)];
    }
  }
  return a;
}

export function unionBox(boxes: BBox[]): BBox {
  return boxes.reduce<BBox>(
    (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])],
    [...EMPTY_BOX],
  );
}

export function inBox([x, y]: Point, b: BBox): boolean {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

export interface Piece {
  mid: Point;
  meters: number;
}

/**
 * Split one segment into equal pieces no longer than `maxLen` metres.
 * Each piece is reported by its midpoint and length.
 */
export function segmentPieces(a: Point, b: Point, maxLen: number): Piece[] {
  const m = dist(a, b);
  const n = Math.max(1, Math.ceil(m / maxLen));
  const out: Piece[] = [];
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    out.push({ mid: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], meters: m / n });
  }
  return out;
}

/** Split a whole line (a list of points) into pieces no longer than `maxLen` metres. */
export function linePieces(line: Point[], maxLen: number): Piece[] {
  const out: Piece[] = [];
  for (let i = 1; i < line.length; i++) out.push(...segmentPieces(line[i - 1], line[i], maxLen));
  return out;
}

/**
 * Sample an n x n grid of cell centres over the bounding box and keep those inside the geometry.
 */
export function gridInside(g: Geometry, box: BBox, n: number): Point[] {
  const [x0, y0, x1, y1] = box;
  const pts: Point[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const q: Point = [x0 + ((x1 - x0) * (i + 0.5)) / n, y0 + ((y1 - y0) * (j + 0.5)) / n];
      if (inside(q, g)) pts.push(q);
    }
  }
  return pts;
}
