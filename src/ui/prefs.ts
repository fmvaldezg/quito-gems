// Left panel: the language switch, presets, one slider per gem, and the area/residents switch.
// Its listeners are on #prefs itself (main.ts), so redrawing it in another language keeps them.

import { GEM_GROUPS, PRESETS, type GemDef, type PresetId } from '../config';
import { iconSvg } from '../icons';
import { esc } from './format';
import type { State } from './state';
import { LANG, LANG_NAMES, LANGS, TEXT } from './text';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** Static text of the panel. Called at start and when the language changes. */
export function drawPrefsShell(): void {
  const langs = LANGS.map(
    (l) => `<button class="pill" data-lang="${l}" lang="${l}" aria-pressed="${l === LANG}">${esc(LANG_NAMES[l])}</button>`,
  ).join('');
  $('#prefs').innerHTML = `
    <div class="langs" role="group" aria-label="${esc(TEXT.langLabel)}">${langs}</div>
    <h1>${esc(TEXT.title)}</h1>
    <p>${esc(TEXT.intro)}</p>
    <div class="row" id="presets"></div>
    <div id="gems"></div>
    <div id="prefs-note" class="note" role="status" hidden></div>
    <div id="basis">
      <div class="soft" id="basis-label">${esc(TEXT.compare)}</div>
      <div class="row" style="margin-top:6px" role="group" aria-labelledby="basis-label">
        <button class="pill" data-basis="area">${esc(TEXT.byArea)}</button>
        <button class="pill" data-basis="people">${esc(TEXT.byPeople)}</button>
      </div>
    </div>`;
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

  const slider = (g: GemDef) => {
    const v = s.w[g.id] ?? 0;
    const t = TEXT.gems[g.id];
    const level = esc(TEXT.levels[v]);
    return `<div class="gem ${v ? '' : 'off'}">
        <label for="g-${g.id}">${iconSvg(g.id, g.color, 18)}<span>${esc(t.name)}</span><output id="o-${g.id}" for="g-${g.id}">${level}</output></label>
        <small id="h-${g.id}">${esc(t.hint)}</small>
        <input type="range" id="g-${g.id}" data-gem="${g.id}" min="0" max="${TEXT.levels.length - 1}" step="1" value="${v}" aria-valuetext="${level}" aria-describedby="h-${g.id}">
      </div>`;
  };
  // One group per heading, skipping headings with no gem to show.
  $('#gems').innerHTML = GEM_GROUPS.map((grp) => {
    const inGroup = gems.filter((g) => g.group === grp);
    if (!inGroup.length) return '';
    return `<div class="gem-group" role="group" aria-labelledby="gg-${grp}">
        <h2 class="gem-group-title" id="gg-${grp}">${esc(TEXT.groups[grp])}</h2>
        ${inGroup.map(slider).join('')}
      </div>`;
  }).join('');

  document
    .querySelectorAll<HTMLButtonElement>('[data-basis]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.basis === s.basis)));
  // The area/residents switch applies only to parishes.
  $('#basis').hidden = s.mode !== 'parish';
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
