// Data sources, gem definitions and presets. Interface wording lives in src/ui/text.ts.

export const CITY_BASE = 'https://geoquito.quito.gob.ec/server/rest/services/';

/** City layers, plus 'places': the OpenStreetMap export served with the site. */
export type SourceId = 'parishes' | 'parks' | 'bikes' | 'metro' | 'ravines' | 'gvi' | 'census' | 'places';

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
  /**
   * For big layers: after the first page, count the rows and fetch the other pages a few at a
   * time. `extra` must then order the rows (orderByFields), so pages cannot overlap.
   */
  parallelPages?: boolean;
  /** Loaded with the census after parish mode is on screen, because it is slow. */
  late?: boolean;
}

/** Only features meeting the urban parishes plus a margin, for layers covering the whole district. */
const URBAN_ENVELOPE =
  '&geometry=' + encodeURIComponent('-78.62,-0.37,-78.43,-0.04') +
  '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects';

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
    // Protected ravines (quebradas vivas) from the 2024 land-use plan. 685 over the district;
    // 530 meet the envelope (checked 2026-12-17).
    id: 'ravines',
    path: 'web_reference_dmot/plan_de_uso_y_gestion_del_suelo_2024/MapServer/14',
    fields: ['superf_ha'],
    maxAllowableOffset: 0.00005,
    extra: URBAN_ENVELOPE,
    expectedRows: 530,
    required: false,
  },
  {
    // Green View Index (MIT Treepedia): share of greenery seen in street photos of 2014-15.
    // 17,064 points in 9 pages, about 2.3 MB.
    id: 'gvi',
    path: 'Hosted/GVI/FeatureServer/0',
    fields: ['greenview'],
    extra: '&orderByFields=fid',
    expectedRows: 17064,
    required: false,
    parallelPages: true,
    late: true,
  },
  {
    // Population by census sector, for hexagon mode only. The layer covers the whole district
    // (7,221 sectors), so only the sectors touching the urban parishes are requested.
    id: 'census',
    path: 'web_reference_dmot/dimension_socioeconomica/MapServer/0',
    fields: ['pobT'],
    maxAllowableOffset: 0.00005,
    extra: URBAN_ENVELOPE,
    required: false,
  },
];

/** The server returns at most this many rows per request. */
export const PAGE_LIMIT = 2000;
export const REQUEST_TIMEOUT_MS = 20_000;
/** Pages fetched at once for a layer with `parallelPages`. */
export const PARALLEL_PAGES = 3;

/** Asks only for the number of rows the layer query would return. */
export function countUrl(s: SourceDef): string {
  return CITY_BASE + s.path + '/query?where=1%3D1&returnCountOnly=true&f=json' + (s.extra ?? '');
}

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
/**
 * Leafy streets: a parish needs this many street photo points, and a hexagon or barrio this many
 * within walking distance, or it has no value for the gem (photos do not cover all of Quito).
 */
export const LEAFY_MIN_PARISH = 50;
export const LEAFY_MIN_NEAR = 10;
/** Only parks with this status count for tree cover. */
export const TREE_DATA_OK = 'Con dato';

export type GemId = 'space' | 'near' | 'tree' | 'bike' | 'metro' | 'ravine' | 'leafy' | PlaceGemId;
/** Gems counted from public/data/osm-places.geojson. Each id is a `cat` written by scripts/prepare-osm.mjs. */
export type PlaceGemId = 'market' | 'library' | 'culture' | 'play' | 'lookout' | 'sport';
export type Basis = 'area' | 'people';
export type Mode = 'parish' | 'barrio' | 'hex';

/** Headings the sliders are grouped under, in this order. */
export type GemGroup = 'green' | 'transit' | 'culture' | 'outdoors';
export const GEM_GROUPS: GemGroup[] = ['green', 'transit', 'culture', 'outdoors'];

export interface GemDef {
  id: GemId;
  source: SourceId;
  group: GemGroup;
  color: string;
  /** Decimals shown for the real value. A gem without `people` ignores the area/residents switch. */
  decimals: { area: number; people?: number };
  /** Decimals for the real value in hexagon mode (barrio averages get at least 1). */
  hexDecimals: number;
}

/** In slider order: grouped by heading. Breakdowns list gems in this order too. */
export const GEMS: GemDef[] = [
  { id: 'space', source: 'parks', group: 'green', color: '#2f8f46', decimals: { area: 1, people: 1 }, hexDecimals: 1 },
  { id: 'near', source: 'parks', group: 'green', color: '#2f8f46', decimals: { area: 1, people: 1 }, hexDecimals: 0 },
  { id: 'tree', source: 'parks', group: 'green', color: '#14572a', decimals: { area: 0 }, hexDecimals: 0 },
  { id: 'leafy', source: 'gvi', group: 'green', color: '#4c9a2a', decimals: { area: 1 }, hexDecimals: 1 },
  { id: 'ravine', source: 'ravines', group: 'green', color: '#6f7f2a', decimals: { area: 1, people: 1 }, hexDecimals: 1 },
  { id: 'bike', source: 'bikes', group: 'transit', color: '#e07a00', decimals: { area: 2, people: 2 }, hexDecimals: 1 },
  { id: 'metro', source: 'metro', group: 'transit', color: '#d3222f', decimals: { area: 0 }, hexDecimals: 0 },
  // Places from OpenStreetMap: counted per km² or per 10,000 residents, or within walking distance.
  { id: 'market', source: 'places', group: 'culture', color: '#8a3ffc', decimals: { area: 2, people: 2 }, hexDecimals: 0 },
  { id: 'library', source: 'places', group: 'culture', color: '#007d79', decimals: { area: 2, people: 2 }, hexDecimals: 0 },
  { id: 'culture', source: 'places', group: 'culture', color: '#b5179e', decimals: { area: 2, people: 2 }, hexDecimals: 0 },
  { id: 'play', source: 'places', group: 'outdoors', color: '#0077b6', decimals: { area: 2, people: 2 }, hexDecimals: 0 },
  { id: 'sport', source: 'places', group: 'outdoors', color: '#1d3557', decimals: { area: 2, people: 2 }, hexDecimals: 0 },
  { id: 'lookout', source: 'places', group: 'outdoors', color: '#8a6d00', decimals: { area: 2, people: 2 }, hexDecimals: 0 },
];

export const isPlaceGem = (id: GemId): id is PlaceGemId => GEMS.some((g) => g.id === id && g.source === 'places');

/** The OpenStreetMap places, prepared by scripts/prepare-osm.mjs. Relative to the site's base. */
/** Street photo dots, from least to most green (0%, 15%, 30% and above). */
export const LEAFY_RAMP = ['#e3ecd5', '#7fb069', '#2f6b1f'] as const;

export const PLACES_FILE = 'data/osm-places.geojson';
/** A place gem with fewer places than this inside the urban parishes is hidden. */
export const MIN_PLACES = 10;

export type Weights = Partial<Record<GemId, number>>;

/** Slider levels 0..4. Labels are in src/ui/text.ts. */
export const MAX_LEVEL = 4;
export const DEFAULT_LEVEL = 2;

export type PresetId = 'everything' | 'green' | 'carfree' | 'culture' | 'outdoors';

/** `null` means every gem at the default level. Gems not listed are set to 0. */
export const PRESETS: Record<PresetId, Weights | null> = {
  everything: null,
  green: { space: 4, near: 3, tree: 3, leafy: 3 },
  carfree: { metro: 4, bike: 4, near: 2 },
  culture: { culture: 4, library: 4, market: 2 },
  outdoors: { lookout: 4, space: 3, ravine: 2, sport: 2, play: 2 },
};

/* ---------- hexagon mode ---------- */

/** H3 resolution of the hexagons shown (about 0.1 km² each). */
export const HEX_RES = 9;
/** Finer H3 resolution used to spread park area and census population over space. */
export const CELL_RES = 11;

/** Settings for barrio and hexagon modes, settled by the user on the real map (2026-12-17). */
export interface Tuning {
  /** Hexagons with fewer estimated residents get no score and are drawn gray. */
  minResidents: number;
  /** The same for barrios. */
  barrioMinResidents: number;
  /** Metro points are max(0, this - metres to the nearest entrance). */
  metroFullM: number;
  /** Share of scored hexagons, best first, that are joined into areas. */
  topShare: number;
}
export const TUNING: Tuning = { minResidents: 50, barrioMinResidents: 50, metroFullM: 800, topShare: 0.1 };
/** How many areas the hexagon list shows. */
export const AREAS_LISTED = 10;

/* ---------- barrio mode ---------- */

/**
 * Barrio boundaries, prepared by scripts/prepare-barrios.sh from the city's Barrio_Sector
 * shapefile (2016). Relative to the site's base. City data: gitignored, not committed.
 */
export const BARRIO_FILE = 'data/barrios.geojson';
/** Census buildings that may be homes, per fine cell (scripts/prepare-homes.mjs). Optional. */
export const HOMES_FILE = 'data/homes.json';
/** Barrios are measured at the centers of resolution 10 cells (about 150 m across) where residents live. */
export const BARRIO_SAMPLE_RES = 10;
/** How many barrios the list shows when nothing is searched. */
export const BARRIOS_LISTED = 25;

export const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';
