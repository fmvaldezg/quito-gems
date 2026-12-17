// MapLibre setup and layers. The map draws what it is given; main.ts decides what that is.

import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BASEMAP_STYLE, BIKE_EXISTING, type Mode } from './config';
import type { BBox, Feature, FeatureCollection, Geometry, Point } from './geo';
import { hexRing } from './hex';
import { titleCase, type CityData } from './measure';
import { fmt } from './ui/format';
import { TEXT } from './ui/text';

const fc = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });
/** Our GeoJSON types are a small subset of MapLibre's; this converts for its API. */
type SourceData = maplibregl.GeoJSONSourceSpecification['data'];
const asData = <P,>(x: FeatureCollection<P>): SourceData => x as unknown as SourceData;

/** Below this zoom a click always picks a parish or hexagon; above it, a click on a gem shows that gem. */
const GEM_CLICK_ZOOM = 12.5;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Score colors, shared by parishes and hexagons. A score below 0 means "no score" (gray). */
const SCORE_COLOR: maplibregl.ExpressionSpecification = [
  'case',
  ['<', ['get', 'score'], 0],
  '#c9ced8',
  ['interpolate', ['linear'], ['get', 'score'], 10, '#e6ecfa', 50, '#7f9fdf', 90, '#1b3f94'],
];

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
  /** Hexagon scores by id, in hexagon mode. Null means no score (gray). */
  hexScores: Map<string, number | null> | null;
  /** Hexagons outlined in bold: the open hexagon or the picked area. */
  selected: string[];
  layers: { parks: boolean; bikes: boolean; metro: boolean };
  pins: Pin[];
}

export interface MapView {
  draw(scene: MapScene): void;
  zoomTo(box: BBox): void;
  /** Hexagon outlines, built once when the hexagon model is ready. */
  setHexes(ids: string[]): void;
}

export interface MapOptions {
  container: HTMLElement;
  bounds: BBox;
  data: CityData;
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
      attributionControl: { compact: true, customAttribution: TEXT.attribution },
    });
  } catch (err) {
    console.warn('[quito-gems] map failed:', err);
    return null;
  }
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  let ready = false;
  let pending: MapScene | null = null;
  let pins: maplibregl.Marker[] = [];
  let hexFeatures: Feature<{ id: string; score: number }>[] = [];
  const gemLayers: string[] = [];

  map.on('load', () => {
    const under = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    const add = (layer: maplibregl.AddLayerObject, below = true) => map.addLayer(layer, below ? under : undefined);

    map.addSource('parishes', { type: 'geojson', data: asData(fc([])) });
    map.addSource('hexes', { type: 'geojson', data: asData(fc([])) });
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
    add({ id: 'parish-lines', type: 'line', source: 'parishes', paint: { 'line-color': '#fff', 'line-width': 1.2 } });
    add({
      id: 'parish-outline',
      type: 'line',
      source: 'parishes',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#15203b', 'line-width': 0.8, 'line-opacity': 0.55 },
    });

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
    if (o.data.metro) {
      const doors = o.data.metro.features.filter((f) => f.geometry);
      map.addSource('metro', { type: 'geojson', data: asData(fc(doors)) });
      add(
        {
          id: 'metro',
          type: 'circle',
          source: 'metro',
          paint: {
            'circle-color': '#d3222f',
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 8],
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 1.2,
          },
        },
        false,
      );
      gemLayers.push('metro');
    }

    map.on('click', (e) => {
      const hit = gemLayers.length ? map.queryRenderedFeatures(e.point, { layers: gemLayers })[0] : undefined;
      if (hit && map.getZoom() >= GEM_CLICK_ZOOM) {
        const a = hit.properties as Record<string, unknown>;
        const [title, sub] =
          hit.layer.id === 'metro'
            ? [TEXT.popup.metro, '']
            : hit.layer.id === 'bikes'
              ? [TEXT.popup.bike, titleCase(a.vias)]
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
      const over = map.queryRenderedFeatures(e.point, { layers: ['parishes', 'hexes'] }).length;
      map.getCanvas().style.cursor = over ? 'pointer' : '';
    });

    ready = true;
    if (pending) draw(pending);
  });

  function setHexes(ids: string[]): void {
    hexFeatures = ids.map((id) => ({ type: 'Feature', geometry: hexPolygon(id), properties: { id, score: -1 } }));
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

    src('parishes').setData(
      asData(
        fc(s.parishes.map((p) => ({ type: 'Feature', geometry: p.geometry, properties: { key: p.key, score: p.score ?? -1 } }))),
      ),
    );
    map.setFilter('open', ['==', ['get', 'key'], s.openParish ?? '']);

    if (hexMode && s.hexScores) {
      for (const f of hexFeatures) f.properties.score = s.hexScores.get(f.properties.id) ?? -1;
      src('hexes').setData(asData(fc(hexFeatures)));
    }
    src('selected').setData(
      asData(fc(s.selected.map((id) => ({ type: 'Feature', geometry: hexPolygon(id), properties: {} })))),
    );

    show('parishes', !hexMode);
    show('parish-lines', !hexMode);
    show('hexes', hexMode);
    show('hex-lines', hexMode);
    show('parish-outline', hexMode);
    show('parks', s.layers.parks);
    show('bikes', s.layers.bikes);
    show('metro', s.layers.metro);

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
    zoomTo(box) {
      map.fitBounds(box, { padding: 40, maxZoom: 15, animate: !reducedMotion() });
    },
  };
}
