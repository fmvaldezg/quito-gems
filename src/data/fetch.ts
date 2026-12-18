// Reading layers from the city server. Works in the browser and in Node (used by scripts/).

import { countUrl, layerUrl, PARALLEL_PAGES, REQUEST_TIMEOUT_MS, type SourceDef } from '../config';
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
    if (def.parallelPages) {
      features.push(...(await otherPages(def, got.length, fetchFn)));
      return checkLayer(def, { ...first, features });
    }
  }
  throw new DataError(`${def.id}: more than ${MAX_PAGES} pages`);
}

/**
 * The pages after the first, `PARALLEL_PAGES` at a time, once the row count is known. Throws if
 * the pages do not add up to the count, so a half-read layer is never used.
 */
async function otherPages(def: SourceDef, pageSize: number, fetchFn: FetchFn): Promise<Feature[]> {
  const c = (await getJson(countUrl(def), fetchFn)) as { count?: unknown };
  const count = Number(c.count);
  if (!Number.isInteger(count) || count < pageSize) throw new DataError(`${def.id}: bad row count`);
  const offsets: number[] = [];
  for (let o = pageSize; o < count; o += pageSize) offsets.push(o);
  if (offsets.length >= MAX_PAGES) throw new DataError(`${def.id}: more than ${MAX_PAGES} pages`);
  const pages: Feature[][] = [];
  for (let i = 0; i < offsets.length; i += PARALLEL_PAGES) {
    const wave = offsets.slice(i, i + PARALLEL_PAGES).map(async (o) => {
      const j = (await getJson(layerUrl(def, o), fetchFn)) as Partial<FeatureCollection>;
      return Array.isArray(j.features) ? j.features : [];
    });
    pages.push(...(await Promise.all(wave)));
  }
  const rest = pages.flat();
  if (pageSize + rest.length !== count) throw new DataError(`${def.id}: got ${pageSize + rest.length} of ${count} rows`);
  return rest;
}
