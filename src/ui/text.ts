// Every piece of interface wording. English is here; Spanish is in text.es.ts, which must have
// the same keys (the type check enforces it). TEXT is the current language: read it at the
// moment of drawing, never copy it into a module-level constant, so a language switch reaches it.
// Values that end up in HTML are written here as plain text and escaped where they are used,
// except the few marked "HTML", which are trusted markup.

import type { GemGroup, GemId, Mode, PresetId } from '../config';
import { ES } from './text.es';

export interface GemText {
  name: string;
  hint: string;
  /** Unit of the real value. A unit starting with "%" is written right after the number. */
  unit: { area: string; people?: string };
  /** Unit of the real value in hexagon mode. */
  hexUnit: string;
  /** Shown instead of a value where the gem has no data. */
  noData?: string;
}

const EN = {
  /** BCP 47 tags: the page's lang attribute and the number and date format. */
  htmlLang: 'en',
  locale: 'en',
  /** Label of the Español / English switch. */
  langLabel: 'Language',
  /** MapLibre's own control labels. */
  mapUi: {
    'Map.Title': 'Map',
    'NavigationControl.ZoomIn': 'Zoom in',
    'NavigationControl.ZoomOut': 'Zoom out',
    'AttributionControl.ToggleAttribution': 'Show or hide credits',
    'Popup.Close': 'Close',
  } as Record<string, string>,
  title: 'Quito Gems',
  intro: 'Say what matters to you and see which parts of urban Quito fit best.',
  levels: ['Off', 'A little', 'Somewhat', 'Important', 'Essential'],
  /** Headings over the sliders. */
  groups: {
    green: 'Green',
    transit: 'Getting around',
    culture: 'Markets and culture',
    outdoors: 'Play and outdoors',
  } satisfies Record<GemGroup, string>,
  presets: {
    everything: 'A bit of everything',
    green: 'Green',
    carfree: 'Car-free',
    culture: 'Culture',
    outdoors: 'Outdoors',
  } satisfies Record<PresetId, string>,
  showGems: 'Show gems on the map',
  symbolsTitle: 'Map symbols',
  /** The symbols list; place gems use their own names. */
  symbols: {
    parks: 'Parks',
    leafy: 'Street photo: darker is greener',
    ravines: 'Protected ravines',
    bike: 'Bike lane',
    metro: 'Metro entrance',
    pins: 'Top 3 in the list',
    none: 'Turn up a slider to see its gems here.',
  },
  compare: 'Compare amounts',
  byArea: 'By area',
  byPeople: 'By residents',
  loading: 'Loading city data…',
  mapLabel: 'Map of Quito',
  legendTitle: 'Match with your choices',
  legendLow: 'Low',
  legendHigh: 'High',

  gems: {
    space: {
      name: 'Park space',
      hint: 'How much park land there is',
      unit: { area: '% of the parish is park', people: 'm² of park per resident' },
      hexUnit: 'ha of park within 800 m',
    },
    near: {
      name: 'Number of parks',
      hint: 'Many parks, however small',
      unit: { area: 'parks per km²', people: 'parks per 10,000 residents' },
      hexUnit: 'parks within 800 m',
    },
    tree: {
      name: 'Leafy parks',
      hint: 'Share of park land under trees',
      unit: { area: '% of park land has trees' },
      hexUnit: '% of that park land has trees',
    },
    bike: {
      name: 'Bike lanes',
      hint: 'Existing lanes in the 2023 city survey',
      unit: { area: 'km of lane per km²', people: 'km of lane per 10,000 residents' },
      hexUnit: 'km of lane within 800 m',
    },
    metro: {
      name: 'Metro on foot',
      hint: 'Share of the parish within 800 m of an entrance (straight line)',
      unit: { area: '% within 800 m of the Metro' },
      hexUnit: 'm to the nearest Metro entrance',
    },
    ravine: {
      name: 'Green ravines',
      hint: 'Protected quebradas; many are steep or closed to walkers',
      unit: { area: '% of the parish is protected ravine', people: 'm² of protected ravine per resident' },
      hexUnit: 'ha of protected ravine within 800 m',
    },
    leafy: {
      name: 'Leafy streets',
      hint: 'Greenery seen from the street, in 2014–15 photos; not all of Quito is covered',
      unit: { area: '% of the street view is green' },
      hexUnit: '% of the street view within 800 m is green',
      noData: 'Too few street photos here, so this gem is left out of the score',
    },
    market: {
      name: 'Markets',
      hint: 'Municipal markets and fairs',
      unit: { area: 'markets per km²', people: 'markets per 10,000 residents' },
      hexUnit: 'markets within 800 m',
    },
    library: {
      name: 'Libraries',
      hint: 'Libraries and free book boxes',
      unit: { area: 'libraries per km²', people: 'libraries per 10,000 residents' },
      hexUnit: 'libraries within 800 m',
    },
    culture: {
      name: 'Museums and arts',
      hint: 'Museums, theaters and arts centers',
      unit: { area: 'places per km²', people: 'places per 10,000 residents' },
      hexUnit: 'museums, theaters or arts centers within 800 m',
    },
    play: {
      name: 'Playgrounds',
      hint: 'Public playgrounds',
      unit: { area: 'playgrounds per km²', people: 'playgrounds per 10,000 residents' },
      hexUnit: 'playgrounds within 800 m',
    },
    lookout: {
      name: 'Lookouts',
      hint: 'Miradores with a view over the city',
      unit: { area: 'lookouts per km²', people: 'lookouts per 10,000 residents' },
      hexUnit: 'lookouts within 800 m',
    },
    sport: {
      name: 'Sports fields',
      hint: 'Public pitches and courts; a group of courts counts once',
      unit: { area: 'fields per km²', people: 'fields per 10,000 residents' },
      hexUnit: 'sports fields within 800 m',
    },
  } satisfies Record<GemId, GemText>,

  missingSource: {
    parks: 'Park data could not be loaded, so the park gems are hidden.',
    bikes: 'Bike lane data could not be loaded, so that gem is hidden.',
    metro: 'Metro data could not be loaded, so that gem is hidden.',
    ravines: 'Ravine data could not be loaded, so that gem is hidden.',
    gvi: 'Street photo data could not be loaded, so leafy streets is hidden.',
    places: 'Places from OpenStreetMap could not be loaded, so markets, libraries, museums, playgrounds, lookouts and sports fields are hidden.',
  } as Record<string, string>,

  ranking: 'Ranking',
  allOff: 'Every slider is off. Turn up at least one to see a ranking.',
  rankingIntro: (n: number) => `${n} urban parishes. Tap one to see why.`,
  back: 'Back to ranking',
  parishFacts: (pop: string, km2: string) => `${pop} residents, ${km2} km²`,
  scoreOf: (pos: number, n: number) => `of 100, number ${pos} of ${n}`,
  offNotCounted: ' (off, not counted)',
  /** Read by screen readers after each gem's points. */
  points: 'points',
  pinLabel: (n: number, name: string) => `Number ${n}: ${name}`,
  serverDown: 'The city’s map server did not answer, so there is nothing to rank yet.',
  retry: 'Try again',
  /** The date comes already formatted. */
  usingCache: (date: string) => `City server unavailable. Showing the copy saved on ${date}.`,
  mapFailed: 'The map could not load, but the ranking still works.',

  howTitle: 'How the score works',
  /** HTML */
  howBody: [
    'For each gem, a parish scores 0 to 100 by how many of the other parishes it beats. Your sliders set how much each gem counts, and the result is the weighted average. It is a comparison within Quito, not a grade.',
    'A park counts only for the parish the city lists it under, even when it sits on a border. Metro distance is measured in a straight line, so Quito’s slopes, ravines and walls are ignored and the real walk can be much longer.',
    'Parishes, residents, parks, bike lanes, Metro entrances, protected ravines (2024 land-use plan), street greenery (Green View Index from Treepedia, a project by the MIT Senseable City Lab, based on 2014–15 street photos) and census population: Municipio de Quito map server. Barrio boundaries: Municipio de Quito, 2016. Census buildings: INEC, 2022 census cartography.',
    'Markets, libraries, museums and arts, playgrounds, lookouts and sports fields: © OpenStreetMap contributors (ODbL). Volunteers map them, so coverage varies by area; a missing place lowers its area’s score. A place counts for the parish it is in.',
    'Leafy streets averages how much of the street view is green in 2014–15 photos. The photos do not cover the far south and north: where there are too few, the gem is left out of that place’s score rather than counted as zero.',
    'In hexagon mode, each hexagon is measured by what lies within 800 m of its center, including gems across parish borders. Residents are estimated from the 2022 census: each census sector’s population is spread over its buildings that may be homes, leaving out parks, sports fields, schools, churches, shops and empty lots (buildings from INEC’s 2022 census cartography). A sector with no such buildings is spread evenly over its area.',
    'In barrio mode, a barrio is measured from the places where its residents live: what lies within 800 m of each place, averaged and weighted by how many people live there. Empty land inside a barrio does not count.',
  ],

  /* ---------- barrio and hexagon modes ---------- */
  modeLabel: 'Show the match by',
  modes: { parish: 'Parishes', barrio: 'Barrios', hex: 'Hexagons' } satisfies Record<Mode, string>,
  preparing: { barrio: 'Barrios…', hex: 'Hexagons…' },
  preparingTitle: { barrio: 'Preparing barrios', hex: 'Preparing hexagons' },
  hexUnavailable: 'Population data could not be loaded, so barrio and hexagon modes are not available.',
  hexFailed: 'Barrios and hexagons could not be prepared, so those modes are not available.',
  barrioUnavailable: 'Barrio boundaries could not be loaded, so barrio mode is not available.',
  legendNoScore: (n: number) => `Fewer than ${n} residents: no score`,
  noScore: (n: number) => `Fewer than ${n} residents live here, so it gets no score and is not compared.`,
  straightLine: 'Distances are straight lines. Quito’s slopes and ravines can make the real walk much longer.',
  /** "Barrio, Parish". */
  placeIn: (barrio: string, parish: string) => `${barrio}, ${parish}`,

  /* ---------- barrio mode ---------- */
  bestBarrios: 'Best barrios',
  barrioIntro: (scored: string, total: string) =>
    `${scored} of ${total} barrios have residents and are compared. Tap one to see why.`,
  searchLabel: 'Find a barrio or parish',
  searchNone: 'No barrio matches that name.',
  searchMore: (shown: number, n: number) => `Showing ${shown} of ${n} matches. Type more to narrow them down.`,
  noScoreShort: 'no score',
  unnamedBarrio: 'Unnamed barrio',
  /** After a name shared by two barrios in one parish: "Calzado 1 Mayo (north)". */
  side: (s: 'north' | 'south' | 'east' | 'west' | number) =>
    typeof s === 'number' ? `(${s})` : `(${({ north: 'north', south: 'south', east: 'east', west: 'west' } as const)[s]})`,
  backBarrios: 'Back to barrios',
  barrioFacts: (parish: string, pop: string, km2: string) => `${parish} · about ${pop} residents · ${km2} km²`,
  barrioScoreOf: (pos: number, n: number) => `of 100, number ${pos} of ${n} barrios with residents`,
  barrioAverages: 'Each value is what residents can reach within 800 m, averaged over where they live in the barrio.',
  barrioCompare: 'A barrio’s score compares it with other barrios. It cannot be compared with a parish or hexagon score.',
  barrioSource: 'Barrio boundaries are from the city’s 2016 map. Some may have changed since.',
  bestAreas: 'Best areas',
  hexIntro: (pct: number, n: string) =>
    `Each area joins neighboring hexagons in the top ${pct}% of ${n} hexagons with residents. Tap one to see its best hexagon.`,
  hexCompare: 'A hexagon’s score compares it with other hexagons. It cannot be compared with a parish or barrio score.',
  areaHexes: (n: number) => (n === 1 ? '1 hexagon' : `${n} hexagons`),
  /** After an area's parish: the barrio its best hexagon is in. */
  areaNear: (barrio: string) => `near ${barrio}`,
  noAreas: 'No hexagon scores above 0 with these settings.',
  backAreas: 'Back to areas',
  hexTitle: (place: string) => `Hexagon in ${place}`,
  hexResidents: (pop: string) => `About ${pop} residents`,
  hexScoreOf: (pos: number, n: number) => `of 100, number ${pos} of ${n} hexagons with residents`,
  noMetro: 'No Metro entrance in the data',
  noData: 'No data here, so this gem is left out of the score',
  seeBestSpots: 'See the best spots inside',

  popup: {
    metro: 'Metro entrance',
    bike: 'Bike lane',
    unnamedPark: 'Park without a name in the city data',
    ravine: 'Protected ravine (quebrada)',
    leafy: 'Street photo, 2014–15',
    leafyValue: (pct: string) => `${pct}% of the view is green`,
    /** Title of a place from OpenStreetMap: its name, or this. */
    unnamedPlace: (gem: string) => `${gem} (no name in OpenStreetMap)`,
  },
  attribution: 'Municipio de Quito',
  osmAttribution: '© OpenStreetMap contributors',
  /** Census population and buildings. */
  inecAttribution: 'INEC, 2022 census',
  /** Street greenery. Treepedia's terms ask for this credit (user, 2026-12-18). */
  mitAttribution: 'Treepedia, MIT Senseable City Lab',
  /** Shown with the OpenStreetMap credit: the date of the data, already formatted. */
  osmDate: (date: string) => `OpenStreetMap data of ${date}`,
};

export type Text = typeof EN;
export type Lang = 'es' | 'en';
export const LANGS: Lang[] = ['es', 'en'];
/** Each language's name, written in that language, for the switch. */
export const LANG_NAMES: Record<Lang, string> = { es: 'Español', en: 'English' };
/** The page opens in Spanish unless the visitor picked English before (user, 2026-12-18). */
export const DEFAULT_LANG: Lang = 'es';

const ALL: Record<Lang, Text> = { es: ES, en: EN };

export let LANG: Lang = DEFAULT_LANG;
export let TEXT: Text = ALL[DEFAULT_LANG];

export function setLang(l: Lang): void {
  LANG = l;
  TEXT = ALL[l];
}
