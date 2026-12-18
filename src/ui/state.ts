import { DEFAULT_LEVEL, GEMS, MAX_LEVEL, type Basis, type Mode, type Weights } from '../config';
import { prefs } from '../data/cache';
import { DEFAULT_LANG, LANGS, type Lang } from './text';

export interface State {
  w: Weights;
  basis: Basis;
  /** Key of the parish whose details are open, or null for the ranking. */
  open: string | null;
  showGems: boolean;
  mode: Mode;
  /** Id of the hexagon whose details are open. */
  hex: string | null;
  /** Hexagons of the area picked from the list, outlined on the map. */
  area: string[] | null;
  /** Id of the barrio whose details are open. */
  barrio: string | null;
  /** Text typed in the barrio search box. */
  query: string;
}

const KEY = 'state';

export function defaultWeights(): Weights {
  return Object.fromEntries(GEMS.map((g) => [g.id, DEFAULT_LEVEL]));
}

/** Saved sliders and basis, ignoring anything malformed. */
export function loadState(): State {
  const saved = prefs.get<{ w?: Record<string, unknown>; basis?: unknown }>(KEY) ?? {};
  const w = defaultWeights();
  for (const g of GEMS) {
    const v = saved.w?.[g.id];
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_LEVEL) w[g.id] = v;
  }
  const basis: Basis = saved.basis === 'people' ? 'people' : 'area';
  return { w, basis, open: null, showGems: true, mode: 'parish', hex: null, area: null, barrio: null, query: '' };
}

export function saveState(s: State): void {
  prefs.set(KEY, { w: s.w, basis: s.basis });
}

const LANG_KEY = 'lang';

/** The language picked on an earlier visit, or Spanish. */
export function loadLang(): Lang {
  const l = prefs.get<unknown>(LANG_KEY);
  return LANGS.find((x) => x === l) ?? DEFAULT_LANG;
}

export function saveLang(l: Lang): void {
  prefs.set(LANG_KEY, l);
}
