// MapLibre setup and layers. The map draws what it is given; main.ts decides what that is.

import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BASEMAP_STYLE, BIKE_EXISTING, GEMS, LEAFY_RAMP, type Mode, type PlaceGemId } from './config';
import type { BBox, Feature, FeatureCollection, Geometry, Point } from './geo';
import { hexRing } from './hex';
import { ICON_GRID, ICONS } from './icons';
import { titleCase, type CityData, type GviProps } from './measure';
import { fmt, fmtDay } from './ui/format';
import { TEXT } from './ui/text';

const fc = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });
/** Our GeoJSON types are a small subset of MapLibre's; this converts for its API. */
type SourceData = maplibregl.GeoJSONSourceSpecification['data'];
const asData = <P,>(x: FeatureCollection<P>): SourceData => x as unknown as SourceData;

/** Below this zoom a click always picks a parish or hexagon; above it, a click on a gem shows that gem. */
const GEM_CLICK_ZOOM = 12.5;
/** From this zoom, Metro entrances and places are round markers with their icon instead of dots. */
const ICON_ZOOM = 13.5;
/** Marker size in CSS pixels at full size, and the pixel ratio it is drawn at. */
const BADGE_PX = 22;
const BADGE_RATIO = 2;

/** A round marker: the gem's color, a white rim, and its Pinhead icon in white. */
function badgeImage(d: string, color: string): ImageData {
  const size = BADGE_PX * BADGE_RATIO;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - BADGE_RATIO, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1.5 * BADGE_RATIO;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  const icon = 12 * BADGE_RATIO;
  ctx.translate((size - icon) / 2, (size - icon) / 2);
  ctx.scale(icon / ICON_GRID, icon / ICON_GRID);
  ctx.fillStyle = '#fff';
  ctx.fill(new Path2D(d));
  return ctx.getImageData(0, 0, size, size);
}

/** Symbol layer drawing badges for the points of a source, from ICON_ZOOM. */
const badgeLayer = (id: string, source: string, image: Expr | string, filter?: Expr): maplibregl.SymbolLayerSpecification => ({
  id,
  type: 'symbol',
  source,
  minzoom: ICON_ZOOM,
  ...(filter ? { filter } : {}),
  layout: {
    'icon-image': image,
    'icon-size': ['interpolate', ['linear'], ['zoom'], ICON_ZOOM, 0.75, 16, 1],
    // Every place is shown, even where markers touch: hiding some would understate a gem.
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  },
});
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Expr = maplibregl.ExpressionSpecification;

/** Score colors, shared by every mode. A score below 0 means "no score" (gray). */
const scoreColor = (score: Expr): Expr => [
  'case',
  ['<', score, 0],
  '#c9ced8',
  ['interpolate', ['linear'], score, 10, '#e6ecfa', 50, '#7f9fdf', 90, '#1b3f94'],
];
const SCORE_COLOR = scoreColor(['get', 'score']);
/** Barrio scores are kept as feature state, so a slider move does not resend their shapes. */
const BARRIO_SCORE: Expr = ['coalesce', ['feature-state', 'score'], -1];

export interface Pin {
  pt: Point;
  label: string;
  onClick: () => void;
}

export interface MapScene {
  mode: Mode;
  parishes: { key: string; geometry: Geometry; score: number | null }[];
  /** Parish outlined in bold. */
  openParish: string | null;
  /** Barrio scores by id, in barrio mode. Null means no score (gray). */
  barrioScores: Map<string, number | null> | null;
  /** Barrio outlined in bold. */
  openBarrio: string | null;
  /** Hexagon scores by id, in hexagon mode. Null means no score (gray). */
  hexScores: Map<string, number | null> | null;
  /** Hexagons outlined in bold: the open hexagon or the picked area. */
  selected: string[];
  layers: { parks: boolean; bikes: boolean; metro: boolean; ravines: boolean; leafy: boolean; places: PlaceGemId[] };
  pins: Pin[];
}

export interface MapView {
  draw(scene: MapScene): void;
  zoomTo(box: BBox): void;
  /** Hexagon outlines, built once when the hexagon model is ready. */
  setHexes(ids: string[]): void;
  /** Barrio shapes, set once when they are measured. */
  setBarrios(barrios: { id: string; geometry: Geometry }[]): void;
  /** Street photo points, set once when they load (after the map is created). */
  setLeafy(points: FeatureCollection<GviProps>): void;
  /** Redo the map's own words (zoom buttons, credits) after a language change. */
  setLanguage(): void;
}

export interface MapOptions {
  container: HTMLElement;
  bounds: BBox;
  data: CityData;
  /** Date of the OpenStreetMap data, for the credit. */
  osmDate: string | null;
  /** A click that did not hit a gem: the caller finds the parish or hexagon. */
  onPick: (pt: Point) => void;
}

const hexPolygon = (id: string): Geometry => ({ type: 'Polygon', coordinates: [hexRing(id)] });

/** Returns null if the map cannot start (no WebGL, for example). The ranking works without it. */
export function createMap(o: MapOptions): MapView | null {
  let map: maplibregl.Map;
  try {
    map = new maplibregl.Map({
      container: o.container,
      style: BASEMAP_STYLE,
      bounds: o.bounds,
      fitBoundsOptions: { padding: 24 },
      attributionControl: false,
      locale: TEXT.mapUi,
    });
  } catch (err) {
    console.warn('[quito-gems] map failed:', err);
    return null;
  }

  // The zoom buttons and the credits take their words when added, so a language change re-adds them.
  let controls: maplibregl.IControl[] = [];
  function addControls(): void {
    controls.forEach((c) => map.removeControl(c));
    controls = [
      new maplibregl.NavigationControl({ showCompass: false }),
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: [
          TEXT.attribution,
          TEXT.inecAttribution,
          TEXT.mitAttribution,
          ...(o.data.places ? [TEXT.osmAttribution + (o.osmDate ? ` (${TEXT.osmDate(fmtDay(o.osmDate))})` : '')] : []),
        ],
      }),
    ];
    map.addControl(controls[0], 'top-right');
    map.addControl(controls[1], 'bottom-right');
  }
  addControls();

  let ready = false;
  let pending: MapScene | null = null;
  let pins: maplibregl.Marker[] = [];
  let hexFeatures: Feature<{ id: string; score: number }>[] = [];
  let barrioIds: string[] = [];
  let barrioFeatures: Feature<{ id: string }>[] | null = null;
  let leafyData: FeatureCollection<GviProps> | null = null;
  const gemLayers: string[] = [];

  map.on('load', () => {
    const under = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    const add = (layer: maplibregl.AddLayerObject, below = true) => map.addLayer(layer, below ? under : undefined);

    map.addSource('parishes', { type: 'geojson', data: asData(fc([])) });
    map.addSource('hexes', { type: 'geojson', data: asData(fc([])) });
    map.addSource('barrios', { type: 'geojson', data: asData(fc([])), promoteId: 'id' });
    map.addSource('selected', { type: 'geojson', data: asData(fc([])) });

    add({
      id: 'parishes',
      type: 'fill',
      source: 'parishes',
      paint: { 'fill-color': SCORE_COLOR, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.72, 14.5, 0.28] },
    });
    add({
      id: 'hexes',
      type: 'fill',
      source: 'hexes',
      layout: { visibility: 'none' },
      paint: {
        'fill-color': SCORE_COLOR,
        'fill-opacity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          11,
          ['case', ['<', ['get', 'score'], 0], 0.5, 0.8],
          15,
          ['case', ['<', ['get', 'score'], 0], 0.25, 0.4],
        ],
      },
    });
    add({
      id: 'hex-lines',
      type: 'line',
      source: 'hexes',
      minzoom: 12,
      layout: { visibility: 'none' },
      paint: { 'line-color': '#fff', 'line-width': 0.5, 'line-opacity': 0.7 },
    });
    add({
      id: 'barrios',
      type: 'fill',
      source: 'barrios',
      layout: { visibility: 'none' },
      paint: {
        'fill-color': scoreColor(BARRIO_SCORE),
        'fill-opacity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          11,
          ['case', ['<', BARRIO_SCORE, 0], 0.5, 0.78],
          15,
          ['case', ['<', BARRIO_SCORE, 0], 0.25, 0.35],
        ],
      },
    });
    add({
      id: 'barrio-lines',
      type: 'line',
      source: 'barrios',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 15, 1.2] },
    });
    add({ id: 'parish-lines', type: 'line', source: 'parishes', paint: { 'line-color': '#fff', 'line-width': 1.2 } });
    add({
      id: 'parish-outline',
      type: 'line',
      source: 'parishes',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#15203b', 'line-width': 0.8, 'line-opacity': 0.55 },
    });

    // Under the parks, which overlap them in a few places.
    if (o.data.ravines) {
      map.addSource('ravines', { type: 'geojson', data: asData(o.data.ravines) });
      add({ id: 'ravines', type: 'fill', source: 'ravines', paint: { 'fill-color': '#6f7f2a', 'fill-opacity': 0.6 } });
      gemLayers.push('ravines');
    }
    if (o.data.parks) {
      map.addSource('parks', { type: 'geojson', data: asData(o.data.parks) });
      add({ id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': '#2f8f46', 'fill-opacity': 0.75 } });
      gemLayers.push('parks');
    }
    if (o.data.bikes) {
      const existing = o.data.bikes.features.filter((f) => f.properties.est_actual === BIKE_EXISTING);
      map.addSource('bikes', { type: 'geojson', data: asData(fc(existing as Feature[])) });
      add({
        id: 'bikes',
        type: 'line',
        source: 'bikes',
        paint: { 'line-color': '#e07a00', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 15, 4] },
      });
      gemLayers.push('bikes');
    }
    add({ id: 'open', type: 'line', source: 'parishes', filter: ['==', ['get', 'key'], ''], paint: { 'line-color': '#15203b', 'line-width': 3 } });
    add({ id: 'selected', type: 'line', source: 'selected', paint: { 'line-color': '#15203b', 'line-width': 2.5 } });
    add({
      id: 'barrio-open',
      type: 'line',
      source: 'barrios',
      filter: ['==', ['get', 'id'], ''],
      layout: { visibility: 'none' },
      paint: { 'line-color': '#15203b', 'line-width': 3 },
    });
    // Street photo points arrive later (setLeafy). Paler is less green.
    map.addSource('leafy', { type: 'geojson', data: asData(fc([])) });
    add({
      id: 'leafy',
      type: 'circle',
      source: 'leafy',
      layout: { visibility: 'none' },
      paint: {
        'circle-color': ['interpolate', ['linear'], ['coalesce', ['get', 'greenview'], 0], 0, LEAFY_RAMP[0], 15, LEAFY_RAMP[1], 30, LEAFY_RAMP[2]],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 15, 4],
      },
    });
    gemLayers.push('leafy');
    if (o.data.places) {
      map.addSource('places', { type: 'geojson', data: asData(o.data.places) });
      // ['match', ['get', 'cat'], 'market', '#8a3ffc', …, fallback]
      const pairs = GEMS.filter((g) => g.source === 'places').flatMap((g) => [g.id, g.color]);
      const color = ['match', ['get', 'cat'], ...pairs, '#56607a'] as unknown as Expr;
      for (const g of GEMS) if (g.source === 'places') map.addImage(`gem-${g.id}`, badgeImage(ICONS[g.id].d, g.color), { pixelRatio: BADGE_RATIO });
      add(
        {
          id: 'places',
          type: 'circle',
          source: 'places',
          maxzoom: ICON_ZOOM,
          filter: ['in', ['get', 'cat'], ['literal', []]],
          paint: {
            'circle-color': color,
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 6.5],
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 1,
          },
        },
        false,
      );
      add(badgeLayer('places-icons', 'places', ['concat', 'gem-', ['get', 'cat']], ['in', ['get', 'cat'], ['literal', []]]), false);
      gemLayers.push('places', 'places-icons');
    }
    if (o.data.metro) {
      const doors = o.data.metro.features.filter((f) => f.geometry);
      map.addSource('metro', { type: 'geojson', data: asData(fc(doors)) });
      add(
        {
          id: 'metro',
          type: 'circle',
          source: 'metro',
          maxzoom: ICON_ZOOM,
          paint: {
            'circle-color': '#d3222f',
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 8],
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 1.2,
          },
        },
        false,
      );
      const metroColor = GEMS.find((g) => g.id === 'metro')!.color;
      map.addImage('gem-metro', badgeImage(ICONS.metro.d, metroColor), { pixelRatio: BADGE_RATIO });
      add(badgeLayer('metro-icons', 'metro', 'gem-metro'), false);
      gemLayers.push('metro', 'metro-icons');
    }

    map.on('click', (e) => {
      const hit = gemLayers.length ? map.queryRenderedFeatures(e.point, { layers: gemLayers })[0] : undefined;
      if (hit && map.getZoom() >= GEM_CLICK_ZOOM) {
        const a = hit.properties as Record<string, unknown>;
        // A badge layer shows the same features as its dot layer.
        const layer = hit.layer.id.replace(/-icons$/, '');
        const gemName = (cat: unknown) => (GEMS.some((g) => g.id === cat) ? TEXT.gems[cat as PlaceGemId].name : '');
        const [title, sub] =
          layer === 'metro'
            ? [TEXT.popup.metro, '']
            : layer === 'bikes'
              ? [TEXT.popup.bike, titleCase(a.vias)]
              : layer === 'places'
                ? [a.name ? String(a.name) : TEXT.popup.unnamedPlace(gemName(a.cat)), a.name ? gemName(a.cat) : '']
                : layer === 'leafy'
                  ? [TEXT.popup.leafy, TEXT.popup.leafyValue(fmt(Number(a.greenview), 0))]
                : layer === 'ravines'
                  ? [TEXT.popup.ravine, a.superf_ha ? fmt(Number(a.superf_ha), 2) + ' ha' : '']
                  : [a.nombre ? titleCase(a.nombre) : TEXT.popup.unnamedPark, a.area_ha ? fmt(Number(a.area_ha), 2) + ' ha' : ''];
        // Built with textContent, so outside text never becomes HTML.
        const el = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = title;
        el.append(strong);
        if (sub) el.append(document.createElement('br'), sub);
        new maplibregl.Popup().setLngLat(e.lngLat).setDOMContent(el).addTo(map);
        return;
      }
      o.onPick([e.lngLat.lng, e.lngLat.lat]);
    });
    map.on('mousemove', (e) => {
      const over = map.queryRenderedFeatures(e.point, { layers: ['parishes', 'barrios', 'hexes'] }).length;
      map.getCanvas().style.cursor = over ? 'pointer' : '';
    });

    ready = true;
    if (pending) draw(pending);
  });

  function setHexes(ids: string[]): void {
    hexFeatures = ids.map((id) => ({ type: 'Feature', geometry: hexPolygon(id), properties: { id, score: -1 } }));
  }

  function setLeafy(points: FeatureCollection<GviProps>): void {
    leafyData = points;
  }

  function setBarrios(barrios: { id: string; geometry: Geometry }[]): void {
    barrioIds = barrios.map((b) => b.id);
    barrioFeatures = barrios.map((b) => ({ type: 'Feature', geometry: b.geometry, properties: { id: b.id } }));
  }

  function draw(s: MapScene): void {
    if (!ready) {
      pending = s;
      return;
    }
    const src = (id: string) => map.getSource(id) as maplibregl.GeoJSONSource;
    const show = (layer: string, on: boolean) => {
      if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');
    };
    const hexMode = s.mode === 'hex';
    const barrioMode = s.mode === 'barrio';

    src('parishes').setData(
      asData(
        fc(s.parishes.map((p) => ({ type: 'Feature', geometry: p.geometry, properties: { key: p.key, score: p.score ?? -1 } }))),
      ),
    );
    map.setFilter('open', ['==', ['get', 'key'], s.openParish ?? '']);

    if (leafyData) {
      src('leafy').setData(asData(leafyData));
      leafyData = null;
    }
    if (barrioFeatures) {
      // Sent once; after that only the feature state changes.
      src('barrios').setData(asData(fc(barrioFeatures)));
      barrioFeatures = null;
    }
    if (barrioMode && s.barrioScores) {
      for (const id of barrioIds) map.setFeatureState({ source: 'barrios', id }, { score: s.barrioScores.get(id) ?? -1 });
    }
    map.setFilter('barrio-open', ['==', ['get', 'id'], s.openBarrio ?? '']);

    if (hexMode && s.hexScores) {
      for (const f of hexFeatures) f.properties.score = s.hexScores.get(f.properties.id) ?? -1;
      src('hexes').setData(asData(fc(hexFeatures)));
    }
    src('selected').setData(
      asData(fc(s.selected.map((id) => ({ type: 'Feature', geometry: hexPolygon(id), properties: {} })))),
    );

    const parishMode = s.mode === 'parish';
    show('parishes', parishMode);
    show('parish-lines', parishMode);
    show('barrios', barrioMode);
    show('barrio-lines', barrioMode);
    show('barrio-open', barrioMode);
    show('hexes', hexMode);
    show('hex-lines', hexMode);
    show('parish-outline', !parishMode);
    show('ravines', s.layers.ravines);
    show('leafy', s.layers.leafy);
    show('parks', s.layers.parks);
    show('bikes', s.layers.bikes);
    show('metro', s.layers.metro);
    show('metro-icons', s.layers.metro);
    for (const id of ['places', 'places-icons'])
      if (map.getLayer(id)) map.setFilter(id, ['in', ['get', 'cat'], ['literal', s.layers.places]]);

    pins.forEach((m) => m.remove());
    pins = s.pins.map((p, i) => {
      const b = document.createElement('button');
      b.className = 'pin';
      b.textContent = String(i + 1);
      b.setAttribute('aria-label', p.label);
      b.onclick = (e) => {
        e.stopPropagation();
        p.onClick();
      };
      return new maplibregl.Marker({ element: b }).setLngLat(p.pt).addTo(map);
    });
  }

  return {
    draw,
    setHexes,
    setBarrios,
    setLeafy,
    setLanguage() {
      map._locale = { ...map._locale, ...TEXT.mapUi };
      map.getCanvas().setAttribute('aria-label', TEXT.mapUi['Map.Title']);
      addControls();
    },
    zoomTo(box) {
      map.fitBounds(box, { padding: 40, maxZoom: 15, animate: !reducedMotion() });
    },
  };
}
