// Every piece of interface wording, in one place so a Spanish version can be added.
// Values that end up in HTML are written here as plain text and escaped where they are used,
// except the few marked "HTML", which are trusted markup.

import type { GemId, PresetId } from '../config';

export interface GemText {
  name: string;
  hint: string;
  /** Unit of the real value. A unit starting with "%" is written right after the number. */
  unit: { area: string; people?: string };
  /** Unit of the real value in hexagon mode. */
  hexUnit: string;
}

export const TEXT = {
  title: 'Quito Gems',
  intro: 'Say what matters to you and see which urban parishes fit best.',
  levels: ['Off', 'A little', 'Somewhat', 'Important', 'Essential'],
  presets: {
    everything: 'A bit of everything',
    green: 'Green',
    carfree: 'Car-free',
  } satisfies Record<PresetId, string>,
  showGems: 'Show gems on the map',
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
  } satisfies Record<GemId, GemText>,

  missingSource: {
    parks: 'Park data could not be loaded, so the park gems are hidden.',
    bikes: 'Bike lane data could not be loaded, so that gem is hidden.',
    metro: 'Metro data could not be loaded, so that gem is hidden.',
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
  usingCache: (date: string) => `City server unavailable. Showing the copy saved on ${date}.`,
  mapFailed: 'The map could not load, but the ranking still works.',

  howTitle: 'How the score works',
  /** HTML */
  howBody: [
    'For each gem, a parish scores 0 to 100 by how many of the other parishes it beats. Your sliders set how much each gem counts, and the result is the weighted average. It is a comparison within Quito, not a grade.',
    'A park counts only for the parish the city lists it under, even when it sits on a border. Metro distance is measured in a straight line, so Quito’s slopes, ravines and walls are ignored and the real walk can be much longer.',
    'Parishes, residents, parks, bike lanes, Metro entrances and census population: Municipio de Quito map server.',
    'In hexagon mode, each hexagon is measured by what lies within 800 m of its center, including gems across parish borders. Residents are estimated by spreading each census sector’s population evenly over its area.',
  ],

  /* ---------- hexagon mode ---------- */
  modeLabel: 'Show the match by',
  modes: { parish: 'Parishes', hex: 'Hexagons' },
  hexPreparing: 'Hexagons…',
  hexPreparingTitle: 'Preparing hexagons',
  hexUnavailable: 'Population data could not be loaded, so hexagon mode is not available.',
  hexFailed: 'Hexagons could not be prepared, so hexagon mode is not available.',
  legendNoScore: (n: number) => `Fewer than ${n} residents: no score`,
  bestAreas: 'Best areas',
  hexIntro: (pct: number, n: string) =>
    `Each area joins neighboring hexagons in the top ${pct}% of ${n} hexagons with residents. Tap one to see its best hexagon.`,
  hexCompare: 'A hexagon’s score compares it with other hexagons. It cannot be compared with a parish score.',
  straightLine: 'Distances are straight lines. Quito’s slopes and ravines can make the real walk much longer.',
  areaHexes: (n: number) => (n === 1 ? '1 hexagon' : `${n} hexagons`),
  noAreas: 'No hexagon scores above 0 with these settings.',
  backAreas: 'Back to areas',
  hexTitle: (parish: string) => `Hexagon in ${parish}`,
  hexResidents: (pop: string) => `About ${pop} residents`,
  hexScoreOf: (pos: number, n: number) => `of 100, number ${pos} of ${n} hexagons with residents`,
  hexNoScore: (n: number) => `Fewer than ${n} residents live here, so it gets no score and is not compared.`,
  noMetro: 'No Metro entrance in the data',
  seeBestSpots: 'See the best spots inside',

  tuning: {
    title: 'Tuning (temporary)',
    intro: 'Starting values for hexagon mode. Changes apply at once and are kept on this device.',
    minResidents: 'Score only hexagons with at least',
    minResidentsUnit: 'residents',
    metroFullM: 'Metro gives points up to',
    metroFullMUnit: 'm away',
    topShare: 'Areas are made from the top',
    topShareUnit: '% of hexagons',
    reset: 'Reset to starting values',
    stats: (scored: number, total: number, areas: number) =>
      `${scored} of ${total} hexagons scored, ${areas} ${areas === 1 ? 'area' : 'areas'} found`,
  },

  popup: {
    metro: 'Metro entrance',
    bike: 'Bike lane',
    unnamedPark: 'Park without a name in the city data',
  },
  attribution: 'Municipio de Quito',
};
