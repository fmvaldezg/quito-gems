// Things drawn on top of the map: the Parishes / Barrios / Hexagons switch and the legend.

import type { Mode, Tuning } from '../config';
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

/** The "Show gems on the map" checkbox, above the legend. Called once. */
export function drawGemsToggle(checked: boolean): void {
  document.querySelector<HTMLElement>('#gems-toggle')!.innerHTML =
    `<label class="check"><input type="checkbox" id="pins"${checked ? ' checked' : ''}> ${esc(TEXT.showGems)}</label>`;
}

export function drawLegend(mode: Mode, t: Tuning): void {
  const el = document.querySelector<HTMLElement>('#legend')!;
  const min = mode === 'barrio' ? t.barrioMinResidents : t.minResidents;
  el.innerHTML =
    `${esc(TEXT.legendTitle)}<span class="ramp"></span><div><em>${esc(TEXT.legendLow)}</em><em>${esc(TEXT.legendHigh)}</em></div>` +
    (mode !== 'parish' ? `<p class="none"><i aria-hidden="true"></i>${esc(TEXT.legendNoScore(min))}</p>` : '');
}
