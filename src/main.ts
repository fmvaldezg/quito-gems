import './style.css';
import { AREAS_LISTED, DEFAULT_LEVEL, GEMS, PRESETS, type GemDef, type GemId, type Mode, type PresetId, type SourceId } from './config';
import { loadCensus, loadCity, type CityLoad } from './data/load';
import { unionBox, type Point } from './geo';
import { findAreas, hexAt, rankHexes, type Area, type HexModel, type HexRanking } from './hex';
import { computeHexes } from './hexRunner';
import { createMap, type MapScene, type MapView, type Pin } from './map';
import { measure, type CityData, type Locator, type Parish } from './measure';
import { rank } from './score';
import { drawLegend, drawModeSwitch, type HexStatus } from './ui/overlay';
import { defaultTuning, drawPrefs, drawPrefsShell, drawTuning, readTuning, setTuningStats, updateSliderLabel } from './ui/prefs';
import { drawHexResults, drawLoading, drawResults, drawResultsShell, drawServerDown, setNotices } from './ui/results';
import { loadState, saveState } from './ui/state';
import { TEXT } from './ui/text';

const state = loadState();
let model: { parishes: Parish[]; find: Locator } | null = null;
let missing: SourceId[] = [];
let notes: string[] = [];
let map: MapView | null = null;
let mapTried = false;

let hexStatus: HexStatus = 'loading';
let hexModel: HexModel | null = null;
let hexIds = new Set<string>();
/** Latest hexagon ranking and areas, kept so clicks can refer to them. */
let hexRanking: HexRanking | null = null;
let areas: Area[] = [];

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** Gems whose data loaded. Before loading, all of them. */
const activeGems = (): GemDef[] => GEMS.filter((g) => !missing.includes(g.source));
const parishName = (key: string) => model?.parishes.find((p) => p.key === key)?.name ?? key;

/* ---------- drawing ---------- */

function update(): void {
  if (!model) return;
  const gems = activeGems();
  const ids = gems.map((g) => g.id);
  const used = (id: GemId) => state.showGems && ids.includes(id) && (state.w[id] ?? 0) > 0;
  const layers = { parks: used('space') || used('near') || used('tree'), bikes: used('bike'), metro: used('metro') };
  let scene: MapScene;

  if (state.mode === 'hex' && hexModel) {
    hexRanking = rankHexes(hexModel.hexes, ids, state.w, state.tuning);
    areas = findAreas(hexRanking.order, state.tuning.topShare, AREAS_LISTED);
    drawHexResults({ ranking: hexRanking, areas, parishName, tuning: state.tuning }, state, gems);
    setTuningStats(TEXT.tuning.stats(hexRanking.all.filter((x) => x.scored).length, hexModel.hexes.length, areas.length));
    scene = {
      mode: 'hex',
      parishes: model.parishes.map((p) => ({ key: p.key, geometry: p.geometry, score: null })),
      openParish: state.open,
      hexScores: new Map(hexRanking.all.map((x) => [x.hex.id, x.score])),
      selected: state.area ?? (state.hex ? [state.hex] : []),
      layers,
      pins: areas.slice(0, 3).map(
        (a, i): Pin => ({
          pt: a.best.hex.center,
          label: TEXT.pinLabel(i + 1, parishName(a.parish)),
          onClick: () => openArea(i),
        }),
      ),
    };
  } else {
    const r = rank(model.parishes, ids, state.w, state.basis);
    drawResults(r, state, gems, hexStatus === 'ready');
    scene = {
      mode: 'parish',
      parishes: r.all.map((x) => ({ key: x.parish.key, geometry: x.parish.geometry, score: x.score })),
      openParish: state.open,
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
  drawLegend(state.mode, state.tuning.minResidents);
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
  if (m === 'hex' && hexStatus !== 'ready') return;
  state.mode = m;
  state.hex = null;
  state.area = null;
  drawModeSwitch(state.mode, hexStatus);
  drawPrefs(state, activeGems());
  update();
}

function onPick(pt: Point): void {
  if (state.mode === 'hex') {
    const id = hexAt(pt, hexIds);
    if (id) openHex(id);
  } else {
    const p = model?.find(pt);
    if (p) openParish(p.key, false);
  }
}

/* ---------- loading ---------- */

async function start(): Promise<void> {
  drawLoading();
  let load: CityLoad;
  try {
    load = await loadCity();
  } catch (err) {
    console.warn('[quito-gems]', err);
    drawServerDown();
    return;
  }
  missing = load.missing;
  model = measure(load.data);

  if (load.cachedAt != null) notes.push(TEXT.usingCache(new Date(load.cachedAt).toLocaleDateString()));
  for (const id of missing) if (TEXT.missingSource[id]) notes.push(TEXT.missingSource[id]);
  setNotices(notes);

  drawPrefs(state, activeGems());
  if (!mapTried) {
    mapTried = true;
    map = createMap({
      container: $('#map'),
      bounds: unionBox(model.parishes.map((p) => p.box)),
      data: load.data,
      onPick,
    });
    if (!map) {
      const p = document.createElement('p');
      p.className = 'map-failed';
      p.textContent = TEXT.mapFailed;
      $('#map').append(p);
    }
  }
  update();
  void startHexes(load.data, model.parishes);
}

/** Hexagon mode loads after parish mode is on screen, so it never delays it. */
async function startHexes(data: CityData, parishes: Parish[]): Promise<void> {
  const { census, cachedAt } = await loadCensus();
  if (!census) {
    hexStatus = 'unavailable';
    notes.push(TEXT.hexUnavailable);
  } else {
    try {
      const { model: m, ms } = await computeHexes({
        parishes: parishes.map((p) => ({ key: p.key, geometry: p.geometry, box: p.box })),
        parks: data.parks,
        bikes: data.bikes,
        metro: data.metro,
        census,
      });
      console.info(`[quito-gems] ${m.hexes.length} hexagons prepared in ${Math.round(ms)} ms`);
      hexModel = m;
      hexIds = new Set(m.hexes.map((h) => h.id));
      map?.setHexes(m.hexes.map((h) => h.id));
      hexStatus = 'ready';
      if (cachedAt != null) notes.push(TEXT.usingCache(new Date(cachedAt).toLocaleDateString()));
    } catch (err) {
      console.warn('[quito-gems] hexagons failed:', err);
      hexStatus = 'unavailable';
      notes.push(TEXT.hexFailed);
    }
  }
  notes = [...new Set(notes)];
  setNotices(notes);
  drawModeSwitch(state.mode, hexStatus);
  update(); // shows the "See the best spots inside" button if a parish is open
}

/* ---------- static text ---------- */
document.title = TEXT.title;
$('#map').setAttribute('aria-label', TEXT.mapLabel);
drawModeSwitch(state.mode, hexStatus);
drawLegend(state.mode, state.tuning.minResidents);
drawPrefsShell();
drawResultsShell();
drawPrefs(state, activeGems());

/* ---------- events ---------- */
$('#gems').addEventListener('input', (e) => {
  const input = e.target as HTMLInputElement;
  const id = input.dataset.gem as GemId | undefined;
  if (!id) return;
  const v = Number(input.value);
  state.w[id] = v;
  updateSliderLabel(input, v);
  update();
});

$('#presets').addEventListener('click', (e) => {
  const k = (e.target as HTMLElement).closest<HTMLElement>('[data-preset]')?.dataset.preset as PresetId | undefined;
  if (!k) return;
  const p = PRESETS[k];
  for (const g of GEMS) state.w[g.id] = p ? (p[g.id] ?? 0) : DEFAULT_LEVEL;
  state.open = null;
  state.hex = null;
  state.area = null;
  drawPrefs(state, activeGems());
  update();
});

document.querySelectorAll<HTMLButtonElement>('[data-basis]').forEach((b) =>
  b.addEventListener('click', () => {
    state.basis = b.dataset.basis === 'people' ? 'people' : 'area';
    drawPrefs(state, activeGems());
    update();
  }),
);

$<HTMLInputElement>('#pins').addEventListener('change', (e) => {
  state.showGems = (e.target as HTMLInputElement).checked;
  update();
});

$('#tuning').addEventListener('input', (e) => {
  const r = readTuning(e.target as HTMLInputElement);
  if (!r) return;
  state.tuning[r[0]] = r[1];
  state.area = null; // areas change with the tuning
  update();
});

$('#tuning').addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('[data-tune-reset]')) return;
  state.tuning = defaultTuning();
  state.area = null;
  drawTuning(state.tuning);
  update();
});

$('#modes').addEventListener('click', (e) => {
  const m = (e.target as HTMLElement).closest<HTMLElement>('[data-mode]')?.dataset.mode;
  if (m === 'parish' || m === 'hex') setMode(m);
});

$('#results').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const open = t.closest<HTMLElement>('[data-open]');
  const area = t.closest<HTMLElement>('[data-area]');
  const spots = t.closest<HTMLElement>('[data-spots]');
  if (open?.dataset.open) openParish(open.dataset.open, true);
  else if (area?.dataset.area) openArea(Number(area.dataset.area));
  else if (spots?.dataset.spots) {
    const p = model?.parishes.find((x) => x.key === spots.dataset.spots);
    setMode('hex');
    if (p) map?.zoomTo(p.box);
  } else if (t.closest('[data-back]')) {
    state.open = null;
    update();
  } else if (t.closest('[data-back-areas]')) {
    state.hex = null;
    state.area = null;
    update();
  } else if (t.closest('[data-retry]')) void start();
});

void start();
