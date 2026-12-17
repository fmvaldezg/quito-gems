// Right panel: the ranking or one parish's breakdown; in hexagon mode, the best areas or one hexagon.

import type { GemDef, Tuning } from '../config';
import type { Area, HexRanking, HexScored } from '../hex';
import { value } from '../measure';
import type { Ranking } from '../score';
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
        return fact(g, open.points[g.id], withUnit(fmt(value(p, g.id, s.basis), dec), unit), !s.w[g.id]);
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

/* ---------- hexagon mode ---------- */

export interface HexView {
  ranking: HexRanking;
  areas: Area[];
  /** Display name of a parish, by key. */
  parishName: (key: string) => string;
  tuning: Tuning;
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
    .map(
      (a, i) => `<li><button data-area="${i}">
        <span class="n">${i + 1}</span>
        <span>${esc(v.parishName(a.parish))} <span class="soft">· ${esc(TEXT.areaHexes(a.ids.length))}</span><span class="bar" aria-hidden="true"><b style="width:${a.score}%"></b></span></span>
        <span class="s">${Math.round(a.score)}</span>
      </button></li>`,
    )
    .join('');
  body().innerHTML = `<h2>${esc(TEXT.bestAreas)}</h2>
    <p class="soft">${esc(TEXT.hexIntro(Math.round(v.tuning.topShare * 100), fmt(v.ranking.order.length, 0)))}</p>
    ${v.areas.length ? `<ol id="list">${items}</ol>` : `<p>${esc(TEXT.noAreas)}</p>`}
    ${hexNotes()}`;
}

function hexDetail(x: HexScored, v: HexView, s: State, gems: GemDef[]): string {
  const h = x.hex;
  const pos = v.ranking.order.indexOf(x) + 1;
  const facts = gems
    .map((g) => {
      const t: GemText = TEXT.gems[g.id];
      let real: string;
      if (g.id === 'metro') {
        real = Number.isFinite(h.raw.metroM) ? withUnit(fmt(h.raw.metroM, 0), t.hexUnit) : TEXT.noMetro;
      } else {
        const n =
          g.id === 'space' ? h.raw.parkHa
          : g.id === 'near' ? h.raw.parks
          : g.id === 'tree' ? (h.raw.treeBase ? (h.raw.treeHa / h.raw.treeBase) * 100 : 0)
          : h.raw.bikeKm;
        real = withUnit(fmt(n, g.hexDecimals), t.hexUnit);
      }
      return fact(g, x.points?.[g.id] ?? null, real, !s.w[g.id]);
    })
    .join('');
  const score =
    x.score != null && pos > 0
      ? `<p><span class="big">${Math.round(x.score)}</span> <span class="soft">${esc(TEXT.hexScoreOf(pos, v.ranking.order.length))}</span></p>`
      : !x.scored
        ? `<div class="note">${esc(TEXT.hexNoScore(v.tuning.minResidents))}</div>`
        : '';
  return `<button class="pill" data-back-areas>${esc(TEXT.backAreas)}</button>
    <h2 style="font-size:24px;margin-top:16px">${esc(TEXT.hexTitle(v.parishName(h.parish)))}</h2>
    <p class="soft">${esc(TEXT.hexResidents(fmt(Math.round(h.pop / 10) * 10, 0)))}</p>
    ${score}
    <div style="margin-top:14px">${facts}</div>
    ${hexNotes()}`;
}
