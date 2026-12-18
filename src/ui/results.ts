// Right panel: the ranking or one parish's breakdown; in barrio mode, the best barrios (with a
// search box) or one barrio; in hexagon mode, the best areas or one hexagon.

import { matchesSearch, type Barrio, type BarrioRanking, type BarrioScored } from '../barrio';
import { BARRIOS_LISTED, TUNING, type GemDef } from '../config';
import { hexValue, type Area, type HexRaw, type HexRanking, type HexScored } from '../hex';
import { value } from '../measure';
import type { Points, Ranking } from '../score';
import { esc, fmt, withUnit } from './format';
import type { State } from './state';
import { TEXT, type GemText } from './text';

const body = () => document.querySelector<HTMLElement>('#results-body')!;
const notices = () => document.querySelector<HTMLElement>('#notices')!;

export function drawResultsShell(): void {
  document.querySelector('#results')!.innerHTML =
    `<div id="notices"></div><div id="results-body" aria-live="polite"></div>`;
}

export function drawLoading(): void {
  body().innerHTML = `<h2>${esc(TEXT.ranking)}</h2><p class="soft">${esc(TEXT.loading)}</p>`;
}

export function drawServerDown(): void {
  body().innerHTML = `<h2>${esc(TEXT.ranking)}</h2>
    <div class="note err">${esc(TEXT.serverDown)}</div>
    <div class="row"><button class="pill" data-retry>${esc(TEXT.retry)}</button></div>`;
}

/** Notes that stay above the ranking while sliders move (stale data, missing sources). */
export function setNotices(lines: string[]): void {
  notices().innerHTML = lines.map((l) => `<div class="note" style="margin:0 0 14px">${esc(l)}</div>`).join('');
}

const noData = (t: GemText) => t.noData ?? TEXT.noData;

const allOff = () => `<h2>${esc(TEXT.ranking)}</h2><p>${esc(TEXT.allOff)}</p>`;

/** One gem in a breakdown: name, points (if any), a bar, and the real value with its unit. */
function fact(g: GemDef, pts: number | null, real: string, off: boolean): string {
  const t: GemText = TEXT.gems[g.id];
  return `<div class="fact"${off ? ' style="opacity:.6"' : ''}>
    <div><strong>${esc(t.name)}</strong>${pts == null ? '' : `<span class="n">${Math.round(pts)} <span class="vh">${esc(TEXT.points)}</span></span>`}</div>
    ${pts == null ? '' : `<span class="bar" aria-hidden="true"><b style="width:${pts}%;background:${g.color}"></b></span>`}
    <span class="soft">${esc(real)}${off ? esc(TEXT.offNotCounted) : ''}</span>
  </div>`;
}

export function drawResults(r: Ranking, s: State, gems: GemDef[], hexReady: boolean): void {
  if (!r.order.length) {
    body().innerHTML = allOff();
    return;
  }
  const open = s.open ? r.order.find((x) => x.parish.key === s.open) : undefined;
  if (open) {
    const p = open.parish;
    const pos = r.order.indexOf(open) + 1;
    const facts = gems
      .map((g) => {
        const t: GemText = TEXT.gems[g.id];
        const usePeople = s.basis === 'people' && t.unit.people != null && g.decimals.people != null;
        const unit = usePeople ? t.unit.people! : t.unit.area;
        const dec = usePeople ? g.decimals.people! : g.decimals.area;
        const v = value(p, g.id, s.basis);
        return fact(g, open.points[g.id], v == null ? noData(t) : withUnit(fmt(v, dec), unit), !s.w[g.id]);
      })
      .join('');
    body().innerHTML = `<button class="pill" data-back>${esc(TEXT.back)}</button>
      <h2 style="font-size:28px;margin-top:16px">${esc(p.name)}</h2>
      <p class="soft">${esc(TEXT.parishFacts(fmt(p.pop, 0), fmt(p.km2, 1)))}</p>
      <p><span class="big">${Math.round(open.score!)}</span> <span class="soft">${esc(TEXT.scoreOf(pos, r.order.length))}</span></p>
      ${hexReady ? `<div class="row"><button class="pill" data-spots="${esc(p.key)}">${esc(TEXT.seeBestSpots)}</button></div>` : ''}
      <div style="margin-top:14px">${facts}</div>`;
    return;
  }
  const items = r.order
    .map(
      (x, i) => `<li><button data-open="${esc(x.parish.key)}">
        <span class="n">${i + 1}</span>
        <span>${esc(x.parish.name)}<span class="bar" aria-hidden="true"><b style="width:${x.score}%"></b></span></span>
        <span class="s">${Math.round(x.score!)}</span>
      </button></li>`,
    )
    .join('');
  body().innerHTML = `<h2>${esc(TEXT.ranking)}</h2>
    <p class="soft">${esc(TEXT.rankingIntro(r.order.length))}</p>
    <ol id="list">${items}</ol>
    <details><summary>${esc(TEXT.howTitle)}</summary>${TEXT.howBody.map((h) => `<p>${h}</p>`).join('')}</details>`;
}

/* ---------- barrio and hexagon modes ---------- */

/**
 * Real values of what lies within walking distance, for a hexagon or a barrio. A barrio's
 * values are averages over its residents, so they get at least one decimal.
 */
function walkFacts(raw: HexRaw, pts: Points | null, s: State, gems: GemDef[], average: boolean): string {
  return gems
    .map((g) => {
      const t: GemText = TEXT.gems[g.id];
      let real: string;
      if (g.id === 'metro') {
        real = Number.isFinite(raw.metroM) ? withUnit(fmt(raw.metroM, 0), t.hexUnit) : TEXT.noMetro;
      } else {
        // The ranked number is the real value for every gem but the Metro.
        const dec = average ? Math.max(1, g.hexDecimals) : g.hexDecimals;
        const v = hexValue({ raw }, g.id, TUNING);
        real = v == null ? noData(t) : withUnit(fmt(v, dec), t.hexUnit);
      }
      return fact(g, pts?.[g.id] ?? null, real, !s.w[g.id]);
    })
    .join('');
}

/** Residents, rounded to tens so an estimate does not look exact. */
const about = (pop: number) => fmt(Math.round(pop / 10) * 10, 0);

/* ---------- barrio mode ---------- */

export interface BarrioView {
  ranking: BarrioRanking;
  parishName: (key: string) => string;
  hexReady: boolean;
}

/** Name, with the side when another barrio in the parish shares it. */
export const barrioLabel = (b: Barrio) => (b.name ? b.name + (b.side != null ? ' ' + TEXT.side(b.side) : '') : TEXT.unnamedBarrio);

const barrioNotes = () =>
  `<p class="soft">${esc(TEXT.barrioCompare)}</p><p class="soft">${esc(TEXT.straightLine)}</p><p class="soft">${esc(TEXT.barrioSource)}</p>`;

export function drawBarrioResults(v: BarrioView, s: State, gems: GemDef[]): void {
  const open = s.barrio ? v.ranking.all.find((x) => x.barrio.id === s.barrio) : undefined;
  if (open) {
    body().innerHTML = barrioDetail(open, v, s, gems);
    return;
  }
  if (!v.ranking.order.length) {
    body().innerHTML = allOff();
    return;
  }
  body().innerHTML = `<h2>${esc(TEXT.bestBarrios)}</h2>
    <p class="soft">${esc(TEXT.barrioIntro(fmt(v.ranking.order.length, 0), fmt(v.ranking.all.length, 0)))}</p>
    <label class="search" for="barrio-search">${esc(TEXT.searchLabel)}
      <input type="search" id="barrio-search" autocomplete="off" spellcheck="false" value="${esc(s.query)}">
    </label>
    <div id="barrio-list"></div>
    ${barrioNotes()}`;
  drawBarrioList(v, s.query);
}

/** The list under the search box: the best barrios, or those matching the search. */
export function drawBarrioList(v: BarrioView, query: string): void {
  const el = document.querySelector<HTMLElement>('#barrio-list');
  if (!el) return;
  const pos = new Map(v.ranking.order.map((x, i) => [x, i + 1]));
  const label = (x: BarrioScored) => barrioLabel(x.barrio);
  let shown: BarrioScored[];
  let note = '';
  if (!query.trim()) {
    shown = v.ranking.order.slice(0, BARRIOS_LISTED);
  } else {
    // Ranked barrios first, best first; then the ones with no score, by name.
    const rest = v.ranking.all.filter((x) => !pos.has(x)).sort((a, b) => label(a).localeCompare(label(b)));
    const found = [...v.ranking.order, ...rest].filter(
      (x) => matchesSearch(label(x), query) || matchesSearch(v.parishName(x.barrio.parish), query),
    );
    shown = found.slice(0, BARRIOS_LISTED);
    if (!found.length) note = TEXT.searchNone;
    else if (found.length > shown.length) note = TEXT.searchMore(shown.length, found.length);
  }
  const items = shown
    .map((x) => {
      const p = pos.get(x);
      return `<li><button data-barrio="${esc(x.barrio.id)}">
        <span class="n">${p ?? '–'}</span>
        <span>${esc(label(x))} <span class="soft">· ${esc(v.parishName(x.barrio.parish))}</span>${
          x.score != null ? `<span class="bar" aria-hidden="true"><b style="width:${x.score}%"></b></span>` : ''
        }</span>
        <span class="s">${x.score != null ? Math.round(x.score) : `<span class="soft">${esc(TEXT.noScoreShort)}</span>`}</span>
      </button></li>`;
    })
    .join('');
  el.innerHTML = (items ? `<ol id="list">${items}</ol>` : '') + (note ? `<p class="soft">${esc(note)}</p>` : '');
}

function barrioDetail(x: BarrioScored, v: BarrioView, s: State, gems: GemDef[]): string {
  const b = x.barrio;
  const pos = v.ranking.order.indexOf(x) + 1;
  const score =
    x.score != null && pos > 0
      ? `<p><span class="big">${Math.round(x.score)}</span> <span class="soft">${esc(TEXT.barrioScoreOf(pos, v.ranking.order.length))}</span></p>`
      : !x.scored
        ? `<div class="note">${esc(TEXT.noScore(TUNING.barrioMinResidents))}</div>`
        : '';
  return `<button class="pill" data-back-barrios>${esc(TEXT.backBarrios)}</button>
    <h2 style="font-size:28px;margin-top:16px">${esc(barrioLabel(b))}</h2>
    <p class="soft">${esc(TEXT.barrioFacts(v.parishName(b.parish), about(b.pop), fmt(b.km2, 2)))}</p>
    ${score}
    ${v.hexReady ? `<div class="row"><button class="pill" data-spots-barrio="${esc(b.id)}">${esc(TEXT.seeBestSpots)}</button></div>` : ''}
    <p class="soft">${esc(TEXT.barrioAverages)}</p>
    <div style="margin-top:14px">${walkFacts(b.raw, x.points, s, gems, true)}</div>
    ${barrioNotes()}`;
}

/* ---------- hexagon mode ---------- */

export interface HexView {
  ranking: HexRanking;
  areas: Area[];
  /** Display name of a parish, by key. */
  parishName: (key: string) => string;
  /** Name of a barrio by index, or null if it has none, is unknown or just repeats the parish name. */
  barrioName: (index: number | undefined, parishKey: string) => string | null;
}

const hexNotes = () => `<p class="soft">${esc(TEXT.hexCompare)}</p><p class="soft">${esc(TEXT.straightLine)}</p>`;

export function drawHexResults(v: HexView, s: State, gems: GemDef[]): void {
  const open = s.hex ? v.ranking.all.find((x) => x.hex.id === s.hex) : undefined;
  if (open) {
    body().innerHTML = hexDetail(open, v, s, gems);
    return;
  }
  if (!v.ranking.order.length) {
    body().innerHTML = allOff();
    return;
  }
  const items = v.areas
    .map((a, i) => {
      const near = v.barrioName(a.barrio, a.parish);
      return `<li><button data-area="${i}">
        <span class="n">${i + 1}</span>
        <span>${esc(v.parishName(a.parish))} <span class="soft">${near ? `· ${esc(TEXT.areaNear(near))} ` : ''}· ${esc(TEXT.areaHexes(a.ids.length))}</span><span class="bar" aria-hidden="true"><b style="width:${a.score}%"></b></span></span>
        <span class="s">${Math.round(a.score)}</span>
      </button></li>`;
    })
    .join('');
  body().innerHTML = `<h2>${esc(TEXT.bestAreas)}</h2>
    <p class="soft">${esc(TEXT.hexIntro(Math.round(TUNING.topShare * 100), fmt(v.ranking.order.length, 0)))}</p>
    ${v.areas.length ? `<ol id="list">${items}</ol>` : `<p>${esc(TEXT.noAreas)}</p>`}
    ${hexNotes()}`;
}

function hexDetail(x: HexScored, v: HexView, s: State, gems: GemDef[]): string {
  const h = x.hex;
  const pos = v.ranking.order.indexOf(x) + 1;
  const parish = v.parishName(h.parish);
  const barrio = v.barrioName(h.barrio, h.parish);
  const score =
    x.score != null && pos > 0
      ? `<p><span class="big">${Math.round(x.score)}</span> <span class="soft">${esc(TEXT.hexScoreOf(pos, v.ranking.order.length))}</span></p>`
      : !x.scored
        ? `<div class="note">${esc(TEXT.noScore(TUNING.minResidents))}</div>`
        : '';
  return `<button class="pill" data-back-areas>${esc(TEXT.backAreas)}</button>
    <h2 style="font-size:24px;margin-top:16px">${esc(TEXT.hexTitle(barrio ? TEXT.placeIn(barrio, parish) : parish))}</h2>
    <p class="soft">${esc(TEXT.hexResidents(about(h.pop)))}</p>
    ${score}
    <div style="margin-top:14px">${walkFacts(h.raw, x.points, s, gems, false)}</div>
    ${hexNotes()}`;
}
