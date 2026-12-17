// Reading layers from the city server. Works in the browser and in Node (used by scripts/).

import { layerUrl, REQUEST_TIMEOUT_MS, type SourceDef } from '../config';
import type { Feature, FeatureCollection } from '../geo';
import { checkLayer, DataError, exceededLimit, throwIfServerError, type Checked } from './check';

export type FetchFn = typeof fetch;

/** A layer should never need more pages than this. Stops a runaway loop. */
const MAX_PAGES = 20;

export async function getJson(url: string, fetchFn: FetchFn = fetch, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  const r = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new DataError('HTTP ' + r.status);
  const j: unknown = await r.json();
  throwIfServerError(j);
  return j;
}

/**
 * Fetches a whole layer as GeoJSON. If the server stops at its row limit,
 * asks for the next page with `resultOffset` until it has everything.
 */
export async function fetchLayer(def: SourceDef, fetchFn: FetchFn = fetch): Promise<Checked> {
  const features: Feature[] = [];
  let first: Record<string, unknown> | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const j = (await getJson(layerUrl(def, features.length), fetchFn)) as Partial<FeatureCollection>;
    first ??= j as Record<string, unknown>;
    const got = Array.isArray(j.features) ? j.features : [];
    features.push(...got);
    if (!exceededLimit(j) || !got.length) {
      return checkLayer(def, { ...first, features });
    }
  }
  throw new DataError(`${def.id}: more than ${MAX_PAGES} pages`);
}
