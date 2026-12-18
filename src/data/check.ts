// Checks on responses from the city server. Pure functions.

import type { BarrioProps } from '../barrio';
import { CELL_RES, HEX_RES, isPlaceGem, type GemId, type SourceDef } from '../config';
import type { HomeCells } from '../hex';
import type { PlaceProps } from '../measure';
import type { FeatureCollection } from '../geo';

export class DataError extends Error {}

/**
 * The server can answer HTTP 200 with `{ error: { message } }`. Throws in that case.
 */
export function throwIfServerError(json: unknown): void {
  if (json && typeof json === 'object' && 'error' in json) {
    const e = (json as { error?: { message?: string; code?: number } }).error;
    throw new DataError('Server error' + (e?.code ? ' ' + e.code : '') + ': ' + (e?.message ?? 'unknown'));
  }
}

/** True when the server cut the response at its row limit and more rows remain. */
export function exceededLimit(json: unknown): boolean {
  if (!json || typeof json !== 'object') return false;
  const j = json as { exceededTransferLimit?: boolean; properties?: { exceededTransferLimit?: boolean } };
  return j.exceededTransferLimit === true || j.properties?.exceededTransferLimit === true;
}

export interface Checked {
  fc: FeatureCollection;
  warnings: string[];
}

/**
 * Makes sure a layer looks usable. Throws if it is not a non-empty FeatureCollection or
 * if an expected field is missing everywhere. An unexpected row count is only a warning,
 * since the city updates its data.
 */
export function checkLayer(def: SourceDef, json: unknown): Checked {
  throwIfServerError(json);
  const j = json as Partial<FeatureCollection> | null;
  if (!j || j.type !== 'FeatureCollection' || !Array.isArray(j.features)) {
    throw new DataError(`${def.id}: not a GeoJSON FeatureCollection`);
  }
  if (!j.features.length) throw new DataError(`${def.id}: no rows`);
  const missing = def.fields.filter((k) => !j.features!.some((f) => f?.properties && k in f.properties));
  if (missing.length) throw new DataError(`${def.id}: missing field(s) ${missing.join(', ')}`);
  const warnings: string[] = [];
  if (def.expectedRows != null && j.features.length !== def.expectedRows) {
    warnings.push(`${def.id}: ${j.features.length} rows, expected ${def.expectedRows}`);
  }
  for (const f of j.features) if (!f.properties) f.properties = {};
  return { fc: j as FeatureCollection, warnings };
}

/** Makes sure the prepared barrio file looks usable. Throws if not. */
export function checkBarrios(json: unknown): FeatureCollection<BarrioProps> {
  const j = json as Partial<FeatureCollection> | null;
  if (!j || j.type !== 'FeatureCollection' || !Array.isArray(j.features) || !j.features.length) {
    throw new DataError('barrios: not a non-empty GeoJSON FeatureCollection');
  }
  const missing = ['id', 'nombre', 'parroquia'].filter((k) => !j.features!.some((f) => f?.properties && k in f.properties));
  if (missing.length) throw new DataError(`barrios: missing field(s) ${missing.join(', ')}`);
  for (const f of j.features) if (!f.properties) f.properties = {};
  return j as FeatureCollection<BarrioProps>;
}

/**
 * Makes sure the OpenStreetMap export looks usable and keeps only places of known gems.
 * Throws if there is nothing usable. Also returns the date of the OpenStreetMap data.
 */
export function checkPlaces(json: unknown): { fc: FeatureCollection<PlaceProps>; osmDate: string | null } {
  const j = json as (Partial<FeatureCollection> & { osm_data?: unknown }) | null;
  if (!j || j.type !== 'FeatureCollection' || !Array.isArray(j.features)) {
    throw new DataError('places: not a GeoJSON FeatureCollection');
  }
  const features = j.features.filter(
    (f) => f?.geometry?.type === 'Point' && typeof f.properties?.cat === 'string' && isPlaceGem(f.properties.cat as GemId),
  ) as unknown as FeatureCollection<PlaceProps>['features'];
  if (!features.length) throw new DataError('places: no places of known gems');
  const osmDate = typeof j.osm_data === 'string' ? j.osm_data.slice(0, 10) : null;
  return { fc: { type: 'FeatureCollection', features }, osmDate };
}

/**
 * Makes sure the prepared homes file (scripts/prepare-homes.mjs) fits the grid: same cell and
 * hexagon resolutions, and pairs of non-negative whole numbers. Throws if not.
 */
export function checkHomes(json: unknown): HomeCells {
  const j = json as { res?: unknown; parentRes?: unknown; cells?: unknown } | null;
  if (!j || typeof j !== 'object') throw new DataError('homes: not an object');
  if (j.res !== CELL_RES || j.parentRes !== HEX_RES) {
    throw new DataError(`homes: made for resolutions ${String(j.res)}/${String(j.parentRes)}, the app uses ${CELL_RES}/${HEX_RES}`);
  }
  const cells = j.cells as Record<string, unknown> | null;
  if (!cells || typeof cells !== 'object' || !Object.keys(cells).length) throw new DataError('homes: no cells');
  const ok = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
  for (const list of Object.values(cells)) {
    if (!Array.isArray(list) || list.length % 2 || !list.every(ok)) throw new DataError('homes: malformed cell list');
  }
  return cells as HomeCells;
}
