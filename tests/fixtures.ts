// Small invented shapes near Quito. Not city data.

import type { Feature, FeatureCollection, Geometry, Point } from '../src/geo';
import type { BikeProps, ParishProps, ParkProps } from '../src/measure';

/** A square polygon, `size` degrees wide, with its south-west corner at (x, y). */
export function square(x: number, y: number, size: number): Geometry {
  return {
    type: 'Polygon',
    coordinates: [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]],
  };
}

export function fc<P>(features: Feature<P>[]): FeatureCollection<P> {
  return { type: 'FeatureCollection', features };
}

export function parishFeature(name: string, geometry: Geometry, pop: number, ha: number): Feature<ParishProps> {
  return { type: 'Feature', geometry, properties: { dpa_despar: name, pob_t: pop, superf_ha: ha } };
}

export function park(props: ParkProps): Feature<ParkProps> {
  return { type: 'Feature', geometry: null, properties: props };
}

export function lane(coords: Point[], est_actual = 'EXISTENTE'): Feature<BikeProps> {
  return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { est_actual } };
}

export function door(pt: Point | null): Feature {
  return { type: 'Feature', geometry: pt ? { type: 'Point', coordinates: pt } : null, properties: {} };
}

/** Two side-by-side squares of 0.01° (about 1.1 km): West at x -78.51, East at x -78.50. */
export const WEST = parishFeature('IÑAQUITO', square(-78.51, -0.2, 0.01), 10_000, 123);
export const EAST = parishFeature('CENTRO HISTORICO', square(-78.5, -0.2, 0.01), 40_000, 123);
