// Loads city layers: live if possible, otherwise the last cached copy.

import { SOURCES, type SourceDef, type SourceId } from '../config';
import type { FeatureCollection } from '../geo';
import type { CensusProps } from '../hex';
import type { CityData } from '../measure';
import { cacheGet, cacheSet } from './cache';
import { fetchLayer } from './fetch';

export interface LayerLoad {
  fc: FeatureCollection | null;
  /** When the cached copy in use was saved, or null if live (or nothing). */
  cachedAt: number | null;
}

/** One layer, falling back to the cached copy. `fc` is null if neither is available. */
export async function loadLayer(def: SourceDef): Promise<LayerLoad> {
  const key = 'city.' + def.id;
  try {
    const { fc, warnings } = await fetchLayer(def);
    for (const w of warnings) console.warn('[quito-gems]', w);
    void cacheSet(key, fc);
    return { fc, cachedAt: null };
  } catch (err) {
    console.warn('[quito-gems]', def.id, 'failed:', err);
    const c = await cacheGet<FeatureCollection>(key);
    return c ? { fc: c.value, cachedAt: c.t } : { fc: null, cachedAt: null };
  }
}

export interface CityLoad {
  data: CityData;
  /** Optional sources that failed and had no cached copy. Their gems are hidden. */
  missing: SourceId[];
  /** Date of the oldest cached copy in use, or null if everything is live. */
  cachedAt: number | null;
}

/** Thrown when a required source (the parishes) is unavailable. */
export class RequiredSourceError extends Error {}

/** The layers parish mode needs. The census layer is loaded separately, so it never delays them. */
const CITY = SOURCES.filter((s) => s.id !== 'census');

export async function loadCity(): Promise<CityLoad> {
  const got: Partial<Record<SourceId, FeatureCollection>> = {};
  const missing: SourceId[] = [];
  let cachedAt: number | null = null;

  await Promise.all(
    CITY.map(async (def) => {
      const r = await loadLayer(def);
      if (r.fc) {
        got[def.id] = r.fc;
        if (r.cachedAt != null) cachedAt = cachedAt == null ? r.cachedAt : Math.min(cachedAt, r.cachedAt);
      } else if (def.required) {
        throw new RequiredSourceError(def.id);
      } else {
        missing.push(def.id);
      }
    }),
  );

  return {
    data: got as unknown as CityData, // parishes is present: it is required
    missing,
    cachedAt,
  };
}

export interface CensusLoad {
  census: FeatureCollection<CensusProps> | null;
  cachedAt: number | null;
}

export async function loadCensus(): Promise<CensusLoad> {
  const r = await loadLayer(SOURCES.find((s) => s.id === 'census')!);
  return { census: r.fc as FeatureCollection<CensusProps> | null, cachedAt: r.cachedAt };
}
