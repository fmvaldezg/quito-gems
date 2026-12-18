import './style.css';
import { applyMeasures, barrioAt, makeBarrios, rankBarrios, type Barrio, type BarrioRanking } from './barrio';
import {
  AREAS_LISTED,
  DEFAULT_LEVEL,
  GEMS,
  isPlaceGem,
  PRESETS,
  SOURCES,
  TUNING,
  type GemDef,
  type GemId,
  type Mode,
  type PlaceGemId,
  type PresetId,
  type SourceDef,
  type SourceId,
} from './config';
import { loadBarrios, loadCensus, loadCity, loadHomes, loadLayer, type CityLoad } from './data/load';
import { unionBox, type FeatureCollection, type Point } from './geo';
import { findAreas, hexAt, rankHexes, type Area, type HexModel, type HexRanking } from './hex';
import { computeModel } from './hexRunner';
import { createMap, type MapScene, type MapView, type Pin } from './map';
import {
  addLeafy,
  measure,
  nameKey,
  placeCounts,
  usableGems,
  type CityData,
  type GviProps,
  type Locator,
  type Parish,
  type PlaceCounts,
} from './measure';
import { rank } from './score';
import { drawGemsToggle, drawLegend, drawModeSwitch, drawSymbols, type Statuses } from './ui/overlay';
import { drawPrefs, drawPrefsShell, updateSliderLabel } from './ui/prefs';
import {
  barrioLabel,
  drawBarrioList,
  drawBarrioResults,
  drawHexResults,
  drawLoading,
  drawResults,
  drawResultsShell,
  drawServerDown,
  setNotices,
  type BarrioView,
} from './ui/results';
import { loadLang, loadState, saveLang, saveState } from './ui/state';
import { fmtDate } from './ui/format';
import { LANGS, setLang, TEXT, type Lang } from './ui/text';

setLang(loadLang());
const state = loadState();
let model: { parishes: Parish[]; find: Locator } | null = null;
let missing: SourceId[] = [];
/** Late sources still loading: their gems are hidden until they arrive. */
let pending: SourceId[] = SOURCES.filter((s) => s.late).map((s) => s.id);
/** Places per place gem inside the urban parishes, once loaded. */
let places: PlaceCounts = {};
/**
 * Notes above the ranking (stale data, missing sources), by id so each shows once. Each is
 * worded when drawn, so a language change rewords it.
 */
const notes = new Map<string, () => string>();
const note = (id: string, text: () => string) => notes.set(id, text);
const drawNotes = () => setNotices([...notes.values()].map((f) => f()).filter(Boolean));
/** Before the city data arrives: what the ranking panel shows. */
let phase: 'loading' | 'down' | 'ready' = 'loading';
let map: MapView | null = null;
let mapTried = false;

/** Barrio and hexagon modes are prepared together, after parish mode is on screen. */
const status: Statuses = { barrio: 'loading', hex: 'loading' };
let hexModel: HexModel | null = null;
let hexIds = new Set<string>();
/** Latest hexagon ranking and areas, kept so clicks can refer to them. */
let hexRanking: HexRanking | null = null;
let areas: Area[] = [];
let barrios: Barrio[] = [];
let barrioRanking: BarrioRanking | null = null;

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** Gems that can be shown. Before loading, the city gems only. */
const activeGems = (): GemDef[] => usableGems(GEMS, [...missing, ...pending], model ? places : null);
const parishName = (key: string) => model?.parishes.find((p) => p.key === key)?.name ?? key;

/** A barrio's name by index, unless it is unnamed, unknown or just repeats the parish name. */
function barrioName(i: number | undefined, parishKey: string): string | null {
  const b = i != null && i >= 0 ? barrios[i] : undefined;
  if (!b?.name) return null;
  return nameKey(b.name) === nameKey(parishName(parishKey)) ? null : barrioLabel(b);
}
const place = (barrio: string | null, parishKey: string) =>
  barrio ? TEXT.placeIn(barrio, parishName(parishKey)) : parishName(parishKey);

const barrioView = (r: BarrioRanking): BarrioView => ({
  ranking: r,
  parishName,
  hexReady: status.hex === 'ready',
});

/* ---------- drawing ---------- */

function update(): void {
  if (!model) return;
  const gems = activeGems();
  const ids = gems.map((g) => g.id);
  const used = (id: GemId) => state.showGems && ids.includes(id) && (state.w[id] ?? 0) > 0;
  const layers = {
    parks: used('space') || used('near') || used('tree'),
    bikes: used('bike'),
    metro: used('metro'),
    ravines: used('ravine'),
    leafy: used('leafy'),
    places: ids.filter((id): id is PlaceGemId => isPlaceGem(id) && used(id)),
  };
  let scene: MapScene;

  const outlines = () => model!.parishes.map((p) => ({ key: p.key, geometry: p.geometry, score: null }));

  if (state.mode === 'barrio' && status.barrio === 'ready') {
    const r = (barrioRanking = rankBarrios(barrios, ids, state.w, TUNING));
    drawBarrioResults(barrioView(r), state, gems);
    scene = {
      mode: 'barrio',
      parishes: outlines(),
      openParish: null,
      barrioScores: new Map(r.all.map((x) => [x.barrio.id, x.score])),
      openBarrio: state.barrio,
      hexScores: null,
      selected: [],
      layers,
      pins: r.order.slice(0, 3).map(
        (x, i): Pin => ({
          pt: x.barrio.center,
          label: TEXT.pinLabel(i + 1, place(barrioLabel(x.barrio), x.barrio.parish)),
          onClick: () => openBarrio(x.barrio.id, false),
        }),
      ),
    };
  } else if (state.mode === 'hex' && hexModel) {
    hexRanking = rankHexes(hexModel.hexes, ids, state.w, TUNING);
    areas = findAreas(hexRanking.order, TUNING.topShare, AREAS_LISTED);
    drawHexResults({ ranking: hexRanking, areas, parishName, barrioName }, state, gems);
    scene = {
      mode: 'hex',
      parishes: outlines(),
      openParish: state.open,
      barrioScores: null,
      openBarrio: null,
      hexScores: new Map(hexRanking.all.map((x) => [x.hex.id, x.score])),
      selected: state.area ?? (state.hex ? [state.hex] : []),
      layers,
      pins: areas.slice(0, 3).map(
        (a, i): Pin => ({
          pt: a.best.hex.center,
          label: TEXT.pinLabel(i + 1, place(barrioName(a.barrio, a.parish), a.parish)),
          onClick: () => openArea(i),
        }),
      ),
    };
  } else {
    const r = rank(model.parishes, ids, state.w, state.basis);
    drawResults(r, state, gems, status.hex === 'ready');
    scene = {
      mode: 'parish',
      parishes: r.all.map((x) => ({ key: x.parish.key, geometry: x.parish.geometry, score: x.score })),
      openParish: state.open,
      barrioScores: null,
      openBarrio: null,
      hexScores: null,
      selected: [],
      layers,
      pins: r.order.slice(0, 3).map(
        (x, i): Pin => ({
          pt: x.parish.center,
          label: TEXT.pinLabel(i + 1, x.parish.name),
          onClick: () => openParish(x.parish.key, false),
        }),
      ),
    };
  }
  drawLegend(state.mode, TUNING);
  drawSymbols(layers, scene.pins.length > 0);
  map?.draw(scene);
  saveState(state);
}

function scrollResultsTop(): void {
  $('#results').scrollTop = 0;
}

function openParish(key: string, zoom: boolean): void {
  state.open = key;
  update();
  scrollResultsTop();
  const p = model?.parishes.find((x) => x.key === key);
  if (zoom && p) map?.zoomTo(p.box);
}

function openBarrio(id: string, zoom: boolean): void {
  state.barrio = id;
  update();
  scrollResultsTop();
  const b = barrios.find((x) => x.id === id);
  if (zoom && b) map?.zoomTo(b.box);
}

function openArea(i: number): void {
  const a = areas[i];
  if (!a) return;
  state.hex = a.best.hex.id;
  state.area = a.ids;
  update();
  scrollResultsTop();
  map?.zoomTo(a.box);
}

function openHex(id: string): void {
  state.hex = id;
  state.area = null;
  update();
  scrollResultsTop();
}

function setMode(m: Mode): void {
  if (m !== 'parish' && status[m] !== 'ready') return;
  state.mode = m;
  state.hex = null;
  state.area = null;
  state.barrio = null;
  drawModeSwitch(state.mode, status);
  drawPrefs(state, activeGems());
  update();
}

function onPick(pt: Point): void {
  if (state.mode === 'hex') {
    const id = hexAt(pt, hexIds);
    if (id) openHex(id);
  } else if (state.mode === 'barrio') {
    const b = barrioAt(barrios, pt);
    if (b) openBarrio(b.id, false);
  } else {
    const p = model?.find(pt);
    if (p) openParish(p.key, false);
  }
}

/* ---------- loading ---------- */

async function start(): Promise<void> {
  phase = 'loading';
  drawLoading();
  let load: CityLoad;
  try {
    load = await loadCity();
  } catch (err) {
    console.warn('[quito-gems]', err);
    phase = 'down';
    drawServerDown();
    return;
  }
  phase = 'ready';
  missing = load.missing;
  model = measure(load.data);
  places = placeCounts(model.parishes);

  const cachedAt = load.cachedAt;
  if (cachedAt != null) note('cache', () => TEXT.usingCache(fmtDate(cachedAt)));
  for (const id of missing) note(id, () => TEXT.missingSource[id] ?? '');
  drawNotes();

  drawPrefs(state, activeGems());
  if (!mapTried) {
    mapTried = true;
    map = createMap({
      container: $('#map'),
      bounds: unionBox(model.parishes.map((p) => p.box)),
      data: load.data,
      osmDate: load.osmDate,
      onPick,
    });
    if (!map) {
      const p = document.createElement('p');
      p.className = 'map-failed';
      p.id = 'map-failed';
      p.textContent = TEXT.mapFailed;
      $('#map').append(p);
    }
  }
  update();
  void startWalk(load.data, model.parishes);
}

/**
 * A late source (street photos), loaded after parish mode is on screen because it is slow. Its
 * gem appears in parish mode as soon as it arrives; barrio and hexagon modes wait for it.
 */
async function loadLate(def: SourceDef, data: CityData, parishes: Parish[]): Promise<void> {
  const r = await loadLayer(def);
  pending = pending.filter((id) => id !== def.id);
  if (r.fc && def.id === 'gvi') {
    data.gvi = r.fc as FeatureCollection<GviProps>;
    addLeafy(parishes, data.gvi);
    map?.setLeafy(data.gvi);
    const cachedAt = r.cachedAt;
    if (cachedAt != null) note(`cache-${def.id}`, () => TEXT.usingCache(fmtDate(cachedAt)));
  } else if (!r.fc) {
    missing.push(def.id);
    note(def.id, () => TEXT.missingSource[def.id] ?? '');
  }
  drawNotes();
  drawPrefs(state, activeGems());
  update();
}

/** Barrio and hexagon modes load after parish mode is on screen, so they never delay it. */
async function startWalk(data: CityData, parishes: Parish[]): Promise<void> {
  const late = Promise.all(SOURCES.filter((s) => s.late).map((s) => loadLate(s, data, parishes)));
  const [{ census, cachedAt }, barrioFc, homes] = await Promise.all([loadCensus(), loadBarrios(), loadHomes(), late]);
  barrios = barrioFc ? makeBarrios(barrioFc) : [];
  if (!barrios.length) note('barrios', () => TEXT.barrioUnavailable);
  if (!census) {
    status.barrio = status.hex = 'unavailable';
    note('hex', () => TEXT.hexUnavailable);
  } else {
    try {
      const { model: m, ms } = await computeModel({
        parishes: parishes.map((p) => ({ key: p.key, geometry: p.geometry, box: p.box })),
        parks: data.parks,
        bikes: data.bikes,
        metro: data.metro,
        ravines: data.ravines,
        gvi: data.gvi,
        places: data.places,
        census,
        homes: homes ?? undefined,
        barrios: barrios.length ? barrios.map((b) => b.geometry) : undefined,
      });
      console.info(
        `[quito-gems] ${m.hex.hexes.length} hexagons and ${barrios.length} barrios prepared in ${Math.round(ms)} ms; ` +
          `residents spread over homes${homes ? '' : ' (no homes file: evenly)'}, ${m.hex.stats.evenSectors} sectors evenly`,
      );
      hexModel = m.hex;
      hexIds = new Set(m.hex.hexes.map((h) => h.id));
      map?.setHexes(m.hex.hexes.map((h) => h.id));
      status.hex = 'ready';
      if (m.barrios && barrios.length) {
        applyMeasures(barrios, m.barrios);
        map?.setBarrios(barrios);
        status.barrio = 'ready';
      } else {
        status.barrio = 'unavailable';
      }
      if (cachedAt != null) note('cache-census', () => TEXT.usingCache(fmtDate(cachedAt)));
    } catch (err) {
      console.warn('[quito-gems] barrios and hexagons failed:', err);
      status.barrio = status.hex = 'unavailable';
      note('hex', () => TEXT.hexFailed);
    }
  }
  drawNotes();
  drawModeSwitch(state.mode, status);
  update(); // shows the "See the best spots inside" button if a parish is open
}

/* ---------- text ---------- */

/** Everything worded: at start, and again in the other language after a switch. */
function drawText(): void {
  document.documentElement.lang = TEXT.htmlLang;
  document.title = TEXT.title;
  $('#map').setAttribute('aria-label', TEXT.mapLabel);
  const failed = document.querySelector('#map-failed');
  if (failed) failed.textContent = TEXT.mapFailed;
  drawModeSwitch(state.mode, status);
  drawLegend(state.mode, TUNING);
  drawGemsToggle(state.showGems);
  drawPrefsShell();
  drawPrefs(state, activeGems());
  drawNotes();
  if (phase === 'loading') drawLoading();
  else if (phase === 'down') drawServerDown();
  else update();
}

function setLanguage(l: Lang): void {
  setLang(l);
  saveLang(l);
  drawText();
  map?.setLanguage();
  // The redraw replaced the switch: keep keyboard focus on it.
  document.querySelector<HTMLElement>(`[data-lang="${l}"]`)?.focus();
}

drawResultsShell();
drawText();

/* ---------- events ---------- */
// Listeners sit on containers that are never redrawn, so a language switch keeps them.
$('#prefs').addEventListener('input', (e) => {
  const input = e.target as HTMLInputElement;
  const id = input.dataset.gem as GemId | undefined;
  if (!id) return;
  const v = Number(input.value);
  state.w[id] = v;
  updateSliderLabel(input, v);
  update();
});

$('#prefs').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const lang = t.closest<HTMLElement>('[data-lang]')?.dataset.lang;
  const l = LANGS.find((x) => x === lang);
  if (l) {
    setLanguage(l);
    return;
  }
  const basis = t.closest<HTMLElement>('[data-basis]')?.dataset.basis;
  if (basis) {
    state.basis = basis === 'people' ? 'people' : 'area';
    drawPrefs(state, activeGems());
    update();
    return;
  }
  const k = t.closest<HTMLElement>('[data-preset]')?.dataset.preset as PresetId | undefined;
  if (!k) return;
  const p = PRESETS[k];
  for (const g of GEMS) state.w[g.id] = p ? (p[g.id] ?? 0) : DEFAULT_LEVEL;
  state.open = null;
  state.hex = null;
  state.area = null;
  state.barrio = null;
  drawPrefs(state, activeGems());
  update();
});

$('#gems-toggle').addEventListener('change', (e) => {
  state.showGems = (e.target as HTMLInputElement).checked;
  update();
});

$('#modes').addEventListener('click', (e) => {
  const m = (e.target as HTMLElement).closest<HTMLElement>('[data-mode]')?.dataset.mode;
  if (m === 'parish' || m === 'barrio' || m === 'hex') setMode(m);
});

$('#results').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const open = t.closest<HTMLElement>('[data-open]');
  const area = t.closest<HTMLElement>('[data-area]');
  const spots = t.closest<HTMLElement>('[data-spots]');
  const barrio = t.closest<HTMLElement>('[data-barrio]');
  const barrioSpots = t.closest<HTMLElement>('[data-spots-barrio]');
  if (open?.dataset.open) openParish(open.dataset.open, true);
  else if (area?.dataset.area) openArea(Number(area.dataset.area));
  else if (barrio?.dataset.barrio) openBarrio(barrio.dataset.barrio, true);
  else if (spots?.dataset.spots) {
    const p = model?.parishes.find((x) => x.key === spots.dataset.spots);
    setMode('hex');
    if (p) map?.zoomTo(p.box);
  } else if (barrioSpots?.dataset.spotsBarrio) {
    const b = barrios.find((x) => x.id === barrioSpots.dataset.spotsBarrio);
    setMode('hex');
    if (b) map?.zoomTo(b.box);
  } else if (t.closest('[data-back-barrios]')) {
    state.barrio = null;
    update();
  } else if (t.closest('[data-back]')) {
    state.open = null;
    update();
  } else if (t.closest('[data-back-areas]')) {
    state.hex = null;
    state.area = null;
    update();
  } else if (t.closest('[data-retry]')) void start();
});

// Typing in the barrio search redraws only the list, so the box keeps focus.
$('#results').addEventListener('input', (e) => {
  const input = e.target as HTMLInputElement;
  if (input.id !== 'barrio-search' || !barrioRanking) return;
  state.query = input.value;
  drawBarrioList(barrioView(barrioRanking), state.query);
});

void start();
