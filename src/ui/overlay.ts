// Things drawn on top of the map: the Parishes / Barrios / Hexagons switch and the legend.

import { GEMS, LEAFY_RAMP, type GemId, type Mode, type PlaceGemId, type Tuning } from '../config';
import { iconSvg } from '../icons';
import { esc } from './format';
import { TEXT } from './text';

export type ModeStatus = 'loading' | 'ready' | 'unavailable';
/** Barrio and hexagon modes load after parish mode, which is always ready. */
export type Statuses = { barrio: ModeStatus; hex: ModeStatus };

export function drawModeSwitch(mode: Mode, st: Statuses): void {
  const el = document.querySelector<HTMLElement>('#modes')!;
  el.setAttribute('aria-label', TEXT.modeLabel);
  const button = (m: 'barrio' | 'hex') => {
    const s = st[m];
    const label = s === 'loading' ? TEXT.preparing[m] : TEXT.modes[m];
    const title =
      s === 'loading' ? TEXT.preparingTitle[m] : s === 'unavailable' ? (m === 'barrio' ? TEXT.barrioUnavailable : TEXT.hexUnavailable) : '';
    return `<button class="pill" data-mode="${m}" aria-pressed="${mode === m}"${s === 'ready' ? '' : ' disabled'}${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</button>`;
  };
  el.innerHTML =
    `<button class="pill" data-mode="parish" aria-pressed="${mode === 'parish'}">${esc(TEXT.modes.parish)}</button>` +
    button('barrio') +
    button('hex');
}

/**
 * The "Show gems on the map" checkbox, with the collapsible list of map symbols under it.
 * Called at start and when the language changes; keeps the list open if it was.
 */
export function drawGemsToggle(checked: boolean): void {
  const el = document.querySelector<HTMLElement>('#gems-toggle')!;
  const open = el.querySelector('details')?.open ?? false;
  el.innerHTML =
    `<label class="check"><input type="checkbox" id="pins"${checked ? ' checked' : ''}> ${esc(TEXT.showGems)}</label>` +
    `<details class="symbols"${open ? ' open' : ''}><summary>${esc(TEXT.symbolsTitle)}</summary><ul id="symbols"></ul></details>`;
}

/** What the map draws for the gems: the same layers main.ts passes to the map. */
export interface ShownLayers {
  parks: boolean;
  bikes: boolean;
  metro: boolean;
  ravines: boolean;
  leafy: boolean;
  places: PlaceGemId[];
}

const color = (id: GemId) => GEMS.find((g) => g.id === id)!.color;

/** The symbols list: only what is on the map now, in slider order, then the numbered pins. */
export function drawSymbols(l: ShownLayers, pins: boolean): void {
  const el = document.querySelector<HTMLElement>('#symbols');
  if (!el) return;
  const s = TEXT.symbols;
  const row = (sym: string, label: string) => `<li><span class="sym-box" aria-hidden="true">${sym}</span>${esc(label)}</li>`;
  const fill = (c: string) => `<i class="sym fill" style="background:${c}"></i>`;
  /** Metro and places are drawn as these badges when zoomed in, and as plain dots further out. */
  const badge = (id: GemId) => `<i class="sym badge" style="background:${color(id)}">${iconSvg(id, '#fff', 11)}</i>`;
  const rows: string[] = [];
  if (l.parks) rows.push(row(fill(color('space')), s.parks));
  if (l.leafy) rows.push(row(`<i class="sym ramp-dots" style="background:linear-gradient(90deg,${LEAFY_RAMP.join(',')})"></i>`, s.leafy));
  if (l.ravines) rows.push(row(fill(color('ravine')), s.ravines));
  if (l.bikes) rows.push(row(`<i class="sym line" style="background:${color('bike')}"></i>`, s.bike));
  if (l.metro) rows.push(row(badge('metro'), s.metro));
  for (const g of GEMS) if ((l.places as GemId[]).includes(g.id)) rows.push(row(badge(g.id), TEXT.gems[g.id].name));
  if (pins) rows.push(row('<i class="sym pin">1</i>', s.pins));
  el.innerHTML = rows.length ? rows.join('') : `<li class="soft">${esc(s.none)}</li>`;
}

export function drawLegend(mode: Mode, t: Tuning): void {
  const el = document.querySelector<HTMLElement>('#legend')!;
  const min = mode === 'barrio' ? t.barrioMinResidents : t.minResidents;
  el.innerHTML =
    `${esc(TEXT.legendTitle)}<span class="ramp"></span><div><em>${esc(TEXT.legendLow)}</em><em>${esc(TEXT.legendHigh)}</em></div>` +
    (mode !== 'parish' ? `<p class="none"><i aria-hidden="true"></i>${esc(TEXT.legendNoScore(min))}</p>` : '');
}
