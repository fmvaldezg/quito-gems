// Checks on responses from the city server. Pure functions.

import type { SourceDef } from '../config';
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
