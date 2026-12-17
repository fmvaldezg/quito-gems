import { DEFAULT_LEVEL, DEFAULT_TUNING, GEMS, MAX_LEVEL, type Basis, type Mode, type Tuning, type Weights } from '../config';
import { prefs } from '../data/cache';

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
  tuning: Tuning;
}

const KEY = 'state';

export function defaultWeights(): Weights {
  return Object.fromEntries(GEMS.map((g) => [g.id, DEFAULT_LEVEL]));
}

/** Saved sliders and basis, ignoring anything malformed. */
export function loadState(): State {
  const saved = prefs.get<{ w?: Record<string, unknown>; basis?: unknown; tuning?: Record<string, unknown> }>(KEY) ?? {};
  const w = defaultWeights();
  for (const g of GEMS) {
    const v = saved.w?.[g.id];
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_LEVEL) w[g.id] = v;
  }
  const basis: Basis = saved.basis === 'people' ? 'people' : 'area';
  const tuning = { ...DEFAULT_TUNING };
  for (const k of Object.keys(tuning) as (keyof Tuning)[]) {
    const v = saved.tuning?.[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) tuning[k] = v;
  }
  return { w, basis, open: null, showGems: true, mode: 'parish', hex: null, area: null, tuning };
}

export function saveState(s: State): void {
  prefs.set(KEY, { w: s.w, basis: s.basis, tuning: s.tuning });
}
