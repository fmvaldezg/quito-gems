// Data sources, gem definitions and presets. Interface wording lives in src/ui/text.ts.

export const CITY_BASE = 'https://geoquito.quito.gob.ec/server/rest/services/';

export type SourceId = 'parishes' | 'parks' | 'bikes' | 'metro' | 'census';

export interface SourceDef {
  id: SourceId;
  /** Layer path under CITY_BASE. Names contain dates, so the city may replace them. */
  path: string;
  fields: string[];
  /** Simplification tolerance in degrees. Changing it changes the scores slightly. */
  maxAllowableOffset?: number;
  /** Extra query parameters, already URL-encoded, starting with '&'. */
  extra?: string;
  /** Rows the layer had when last checked (2026-12-16). A different count is only a warning. */
  expectedRows?: number;
  /** Without a required source nothing can be ranked. Optional ones only hide their gems. */
  required: boolean;
}

export const SOURCES: SourceDef[] = [
  {
    id: 'parishes',
    path: 'Hosted/mb_poblacion_por_parroquia_urr_v2_082026_WFL1/FeatureServer/0',
    fields: ['dpa_despar', 'pob_t', 'superf_ha'],
    maxAllowableOffset: 0.0001,
    expectedRows: 32,
    required: true,
  },
  {
    id: 'parks',
    path: 'Hosted/cobertura_verde_parque_a_2025/FeatureServer/0',
    fields: ['nombre', 'tipo', 'area_ha', 'm2_arbolado', 'estado_dato', 'parroquia'],
    maxAllowableOffset: 0.00005,
    expectedRows: 1819,
    required: false,
  },
  {
    id: 'bikes',
    path: 'Hosted/Ciclov%C3%ADas/FeatureServer/15',
    fields: ['est_actual', 'vias', 'tipologia'],
    expectedRows: 295,
    required: false,
  },
  {
    id: 'metro',
    path: 'Hosted/bocas_metro_p_2025/FeatureServer/0',
    fields: ['fid'],
    expectedRows: 57,
    required: false,
  },
  {
    // Population by census sector, for hexagon mode only. The layer covers the whole district
    // (7,221 sectors), so only the sectors touching the urban parishes are requested.
    id: 'census',
    path: 'web_reference_dmot/dimension_socioeconomica/MapServer/0',
    fields: ['pobT'],
    maxAllowableOffset: 0.00005,
    extra: '&geometry=' + encodeURIComponent('-78.62,-0.37,-78.43,-0.04') +
      '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects',
    required: false,
  },
];

/** The server returns at most this many rows per request. */
export const PAGE_LIMIT = 2000;
export const REQUEST_TIMEOUT_MS = 20_000;

export function layerUrl(s: SourceDef, offset = 0): string {
  let u =
    CITY_BASE +
    s.path +
    '/query?where=1%3D1&f=geojson&outSR=4326&geometryPrecision=5&outFields=' +
    s.fields.join(',');
  if (s.maxAllowableOffset != null) u += '&maxAllowableOffset=' + s.maxAllowableOffset;
  if (s.extra) u += s.extra;
  if (offset > 0) u += '&resultOffset=' + offset;
  return u;
}

/** Metres, straight line, counted as walking distance to the Metro. */
export const WALK_M = 800;
/** Bike lanes are split into pieces no longer than this, each assigned by its midpoint. */
export const BIKE_PIECE_M = 30;
/** Metro coverage samples an N x N grid over each parish's bounding box. */
export const METRO_GRID_N = 60;
/** Only lanes with this status count. */
export const BIKE_EXISTING = 'EXISTENTE';
/** Only parks with this status count for tree cover. */
export const TREE_DATA_OK = 'Con dato';

export type GemId = 'space' | 'near' | 'tree' | 'bike' | 'metro';
export type Basis = 'area' | 'people';
export type Mode = 'parish' | 'hex';

export interface GemDef {
  id: GemId;
  source: SourceId;
  color: string;
  /** Decimals shown for the real value. A gem without `people` ignores the area/residents switch. */
  decimals: { area: number; people?: number };
  /** Decimals for the real value in hexagon mode. */
  hexDecimals: number;
}

export const GEMS: GemDef[] = [
  { id: 'space', source: 'parks', color: '#2f8f46', decimals: { area: 1, people: 1 }, hexDecimals: 1 },
  { id: 'near', source: 'parks', color: '#2f8f46', decimals: { area: 1, people: 1 }, hexDecimals: 0 },
  { id: 'tree', source: 'parks', color: '#14572a', decimals: { area: 0 }, hexDecimals: 0 },
  { id: 'bike', source: 'bikes', color: '#e07a00', decimals: { area: 2, people: 2 }, hexDecimals: 1 },
  { id: 'metro', source: 'metro', color: '#d3222f', decimals: { area: 0 }, hexDecimals: 0 },
];

export type Weights = Partial<Record<GemId, number>>;

/** Slider levels 0..4. Labels are in src/ui/text.ts. */
export const MAX_LEVEL = 4;
export const DEFAULT_LEVEL = 2;

export type PresetId = 'everything' | 'green' | 'carfree';

/** `null` means every gem at the default level. Gems not listed are set to 0. */
export const PRESETS: Record<PresetId, Weights | null> = {
  everything: null,
  green: { space: 4, near: 3, tree: 3 },
  carfree: { metro: 4, bike: 4, near: 2 },
};

/* ---------- hexagon mode ---------- */

/** H3 resolution of the hexagons shown (about 0.1 km² each). */
export const HEX_RES = 9;
/** Finer H3 resolution used to spread park area and census population over space. */
export const CELL_RES = 11;

/** Starting values, to tune on the real map. The tuning panel can change them live. */
export interface Tuning {
  /** Hexagons with fewer estimated residents get no score and are drawn gray. */
  minResidents: number;
  /** Metro points are max(0, this - metres to the nearest entrance). */
  metroFullM: number;
  /** Share of scored hexagons, best first, that are joined into areas. */
  topShare: number;
}
export const DEFAULT_TUNING: Tuning = { minResidents: 50, metroFullM: 1600, topShare: 0.1 };
/** How many areas the hexagon list shows. */
export const AREAS_LISTED = 10;

export const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';
