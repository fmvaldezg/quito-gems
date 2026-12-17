// Things drawn on top of the map: the Parishes / Hexagons switch and the legend.

import type { Mode } from '../config';
import { esc } from './format';
import { TEXT } from './text';

export type HexStatus = 'loading' | 'ready' | 'unavailable';

export function drawModeSwitch(mode: Mode, hex: HexStatus): void {
  const el = document.querySelector<HTMLElement>('#modes')!;
  el.setAttribute('aria-label', TEXT.modeLabel);
  const hexLabel = hex === 'loading' ? TEXT.hexPreparing : TEXT.modes.hex;
  const hexTitle = hex === 'loading' ? TEXT.hexPreparingTitle : hex === 'unavailable' ? TEXT.hexUnavailable : '';
  el.innerHTML =
    `<button class="pill" data-mode="parish" aria-pressed="${mode === 'parish'}">${esc(TEXT.modes.parish)}</button>` +
    `<button class="pill" data-mode="hex" aria-pressed="${mode === 'hex'}"${hex === 'ready' ? '' : ' disabled'}${hexTitle ? ` title="${esc(hexTitle)}"` : ''}>${esc(hexLabel)}</button>`;
}

export function drawLegend(mode: Mode, minResidents: number): void {
  const el = document.querySelector<HTMLElement>('#legend')!;
  el.innerHTML =
    `${esc(TEXT.legendTitle)}<span class="ramp"></span><div><em>${esc(TEXT.legendLow)}</em><em>${esc(TEXT.legendHigh)}</em></div>` +
    (mode === 'hex' ? `<p class="none"><i aria-hidden="true"></i>${esc(TEXT.legendNoScore(minResidents))}</p>` : '');
}
