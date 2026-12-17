// Left panel: presets, one slider per gem, the area/residents switch, and the temporary tuning panel.

import { DEFAULT_TUNING, PRESETS, type GemDef, type PresetId, type Tuning } from '../config';
import { esc } from './format';
import type { State } from './state';
import { TEXT } from './text';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** Tuning sliders. `scale` converts the stored value to what the slider shows (share -> %). */
const TUNE: { key: keyof Tuning; min: number; max: number; step: number; scale: number }[] = [
  { key: 'minResidents', min: 0, max: 500, step: 10, scale: 1 },
  { key: 'metroFullM', min: 800, max: 3000, step: 100, scale: 1 },
  { key: 'topShare', min: 2, max: 30, step: 1, scale: 100 },
];

/** Static text of the panel. Called once. */
export function drawPrefsShell(): void {
  const t = TEXT.tuning;
  $('#prefs').innerHTML = `
    <h1>${esc(TEXT.title)}</h1>
    <p>${esc(TEXT.intro)}</p>
    <div class="row" id="presets"></div>
    <div id="gems"></div>
    <div id="prefs-note" class="note" role="status" hidden></div>
    <label class="check"><input type="checkbox" id="pins" checked> ${esc(TEXT.showGems)}</label>
    <div id="basis">
      <div class="soft" id="basis-label">${esc(TEXT.compare)}</div>
      <div class="row" style="margin-top:6px" role="group" aria-labelledby="basis-label">
        <button class="pill" data-basis="area">${esc(TEXT.byArea)}</button>
        <button class="pill" data-basis="people">${esc(TEXT.byPeople)}</button>
      </div>
    </div>
    <details id="tuning" hidden>
      <summary>${esc(t.title)}</summary>
      <p class="soft">${esc(t.intro)}</p>
      ${TUNE.map(
        (x) => `<div class="tune">
          <label for="t-${x.key}">${esc(t[x.key])} <output id="ot-${x.key}"></output> ${esc(t[`${x.key}Unit`])}</label>
          <input type="range" id="t-${x.key}" data-tune="${x.key}" min="${x.min}" max="${x.max}" step="${x.step}">
        </div>`,
      ).join('')}
      <p class="soft" id="tune-stats" role="status"></p>
      <button class="pill" data-tune-reset>${esc(t.reset)}</button>
    </details>`;
}

/** Presets, sliders and the switches, for the gems that have data and the current mode. */
export function drawPrefs(s: State, gems: GemDef[]): void {
  const ids = new Set(gems.map((g) => g.id));
  const presets = (Object.keys(PRESETS) as PresetId[]).filter((k) => {
    const p = PRESETS[k];
    return !p || Object.keys(p).some((id) => ids.has(id as GemDef['id']));
  });
  $('#presets').innerHTML = presets
    .map((k) => `<button class="pill" data-preset="${k}">${esc(TEXT.presets[k])}</button>`)
    .join('');

  $('#gems').innerHTML = gems
    .map((g) => {
      const v = s.w[g.id] ?? 0;
      const t = TEXT.gems[g.id];
      const level = esc(TEXT.levels[v]);
      return `<div class="gem ${v ? '' : 'off'}">
        <label for="g-${g.id}"><i style="background:${g.color}" aria-hidden="true"></i><span>${esc(t.name)}</span><output id="o-${g.id}" for="g-${g.id}">${level}</output></label>
        <small id="h-${g.id}">${esc(t.hint)}</small>
        <input type="range" id="g-${g.id}" data-gem="${g.id}" min="0" max="${TEXT.levels.length - 1}" step="1" value="${v}" aria-valuetext="${level}" aria-describedby="h-${g.id}">
      </div>`;
    })
    .join('');

  document
    .querySelectorAll<HTMLButtonElement>('[data-basis]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.basis === s.basis)));
  // The area/residents switch does not apply to hexagons.
  $('#basis').hidden = s.mode === 'hex';
  $('#tuning').hidden = s.mode !== 'hex';
  drawTuning(s.tuning);
}

export function drawTuning(t: Tuning): void {
  for (const x of TUNE) {
    const v = Math.round(t[x.key] * x.scale);
    $<HTMLInputElement>(`#t-${x.key}`).value = String(v);
    $(`#ot-${x.key}`).textContent = String(v);
  }
}

/** Reads one tuning slider into the state's units. */
export function readTuning(input: HTMLInputElement): [keyof Tuning, number] | null {
  const x = TUNE.find((t) => t.key === input.dataset.tune);
  if (!x) return null;
  $(`#ot-${x.key}`).textContent = input.value;
  return [x.key, Number(input.value) / x.scale];
}

export const defaultTuning = (): Tuning => ({ ...DEFAULT_TUNING });

export function setTuningStats(text: string): void {
  $('#tune-stats').textContent = text;
}

/** Update one slider's label in place, so the slider keeps keyboard focus. */
export function updateSliderLabel(input: HTMLInputElement, v: number): void {
  const label = TEXT.levels[v];
  $(`#o-${input.dataset.gem}`).textContent = label;
  input.setAttribute('aria-valuetext', label);
  input.closest('.gem')?.classList.toggle('off', !v);
}

export function setPrefsNote(text: string | null): void {
  const el = $('#prefs-note');
  el.hidden = !text;
  el.textContent = text ?? '';
}
