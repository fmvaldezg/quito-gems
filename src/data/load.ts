// Loads city layers: live if possible, otherwise the last cached copy.

import type { BarrioProps } from '../barrio';
import { BARRIO_FILE, HOMES_FILE, PLACES_FILE, SOURCES, type SourceDef, type SourceId } from '../config';
import type { FeatureCollection } from '../geo';
import type { CensusProps, HomeCells } from '../hex';
import type { CityData, PlaceProps } from '../measure';
import { cacheGet, cacheSet } from './cache';
import { checkBarrios, checkHomes, checkPlaces } from './check';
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
  /** Date of the OpenStreetMap data, if the places loaded. */
  osmDate: string | null;
}

/** Thrown when a required source (the parishes) is unavailable. */
export class RequiredSourceError extends Error {}

/** The layers parish mode needs. The census and late layers are loaded separately, so they never delay them. */
const CITY = SOURCES.filter((s) => s.id !== 'census' && !s.late);

export async function loadCity(): Promise<CityLoad> {
  const got: Partial<Record<SourceId, FeatureCollection>> = {};
  let places: FeatureCollection<PlaceProps> | undefined;
  const missing: SourceId[] = [];
  let cachedAt: number | null = null;
  let osmDate: string | null = null;

  await Promise.all([
    loadPlaces().then((r) => {
      if (r) {
        places = r.fc;
        osmDate = r.osmDate;
      } else missing.push('places');
    }),
    ...CITY.map(async (def) => {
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
  ]);

  return {
    data: { ...got, places } as unknown as CityData, // parishes is present: it is required
    missing,
    cachedAt,
    osmDate,
  };
}

/** The OpenStreetMap export, served with the site. Null if it is missing or malformed. */
export async function loadPlaces(): Promise<{ fc: FeatureCollection<PlaceProps>; osmDate: string | null } | null> {
  try {
    const res = await fetch(import.meta.env.BASE_URL + PLACES_FILE);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return checkPlaces(await res.json());
  } catch (err) {
    console.warn('[quito-gems] places failed:', err);
    return null;
  }
}

export interface CensusLoad {
  census: FeatureCollection<CensusProps> | null;
  cachedAt: number | null;
}

export async function loadCensus(): Promise<CensusLoad> {
  const r = await loadLayer(SOURCES.find((s) => s.id === 'census')!);
  return { census: r.fc as FeatureCollection<CensusProps> | null, cachedAt: r.cachedAt };
}

/** The prepared barrio file, served with the site. Null if it is missing or malformed. */
export async function loadBarrios(): Promise<FeatureCollection<BarrioProps> | null> {
  try {
    const res = await fetch(import.meta.env.BASE_URL + BARRIO_FILE);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return checkBarrios(await res.json());
  } catch (err) {
    console.warn('[quito-gems] barrios failed:', err);
    return null;
  }
}

/** The prepared homes file, served with the site. Null if it is missing or malformed. */
export async function loadHomes(): Promise<HomeCells | null> {
  try {
    const res = await fetch(import.meta.env.BASE_URL + HOMES_FILE);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return checkHomes(await res.json());
  } catch (err) {
    console.warn('[quito-gems] homes failed, spreading residents evenly over each census sector:', err);
    return null;
  }
}
