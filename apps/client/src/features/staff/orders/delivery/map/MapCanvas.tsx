import { setWorkerUrl, addProtocol, Map as GlMap, Marker, LngLatBounds, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { useEffect, useRef, useState } from 'react';
import type { LatLng, TrailPoint } from '@pos/domain';
import { t } from '../../../../../i18n';
import { MAP_URL } from './map-file';
import type { Pin } from './model';

// 12r v0.10 MP-1: MapLibre over the hub's own city file. Loaded only when a map is opened (MapPane's lazy import), so it is
// never in the staff bundle. The worker is a file of the build (`worker-src 'self'`, MP-4). No `glyphs` in the style:
// MapLibre draws the names with the page's own fonts, so nothing is fetched from anywhere but the hub.

setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

/** The street map of a Protomaps v4 extract (OpenStreetMap data), in the colours of the frames. */
function style(language: string): StyleSpecification {
  const name = ['coalesce', ['get', `name:${language}`], ['get', 'name']] as never;
  const text = { 'text-field': name, 'text-font': ['Figtree', 'Noto Nastaliq Urdu'] };
  const halo = { 'text-color': '#5b5148', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 };
  const width = (base: number) => ['interpolate', ['exponential', 1.6], ['zoom'], 10, base / 8, 15, base, 18, base * 4] as never;
  const road = (id: string, kinds: string[], base: number) => ({
    id, type: 'line' as const, source: 'city', 'source-layer': 'roads', filter: ['in', ['get', 'kind'], ['literal', kinds]] as never, layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const }, paint: { 'line-color': '#ffffff', 'line-width': width(base) },
  });
  return {
    version: 8,
    sources: { city: { type: 'vector', url: `pmtiles://${new URL(MAP_URL, window.location.href).href}` } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': '#E9E4DA' } },
      { id: 'park', type: 'fill', source: 'city', 'source-layer': 'landuse', filter: ['in', ['get', 'kind'], ['literal', ['park', 'garden', 'golf_course', 'cemetery', 'grass', 'forest', 'wood', 'playground', 'recreation_ground']]], paint: { 'fill-color': '#CFE0C3' } },
      { id: 'water', type: 'fill', source: 'city', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#BBD5E3' } },
      { id: 'canal', type: 'line', source: 'city', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#BBD5E3', 'line-width': width(4) } },
      { id: 'building', type: 'fill', source: 'city', 'source-layer': 'buildings', minzoom: 15, paint: { 'fill-color': '#DDD6C9' } },
      road('path', ['path', 'other'], 1),
      road('minor', ['minor_road'], 4),
      road('major', ['major_road', 'medium_road'], 7),
      road('highway', ['highway'], 9),
      { id: 'road-name', type: 'symbol', source: 'city', 'source-layer': 'roads', minzoom: 13, layout: { ...text, 'symbol-placement': 'line', 'text-size': 13 }, paint: halo },
      { id: 'place-name', type: 'symbol', source: 'city', 'source-layer': 'places', layout: { ...text, 'text-size': 15 }, paint: halo },
    ],
  };
}

export interface MapCanvasProps {
  pins: readonly Pin[];
  /** GH-2: each segment is one line; nothing is drawn between two of them */
  line?: readonly TrailPoint[][];
  /** another value = the view fits everything again */
  fitKey: string;
  /** looked at closely instead of fitting everything */
  focus?: LatLng | null;
  language: string;
  onPin?(trip_id: string): void;
  /** no WebGL on this device */
  onFail(): void;
}

function pinElement(pin: Pin, onPin: MapCanvasProps['onPin']): HTMLElement {
  const el = document.createElement(pin.trip_id === undefined || onPin === undefined ? 'div' : 'button');
  el.className = `rm-pin rm-pin--${pin.kind}${pin.selected === true ? ' rm-pin--sel' : ''}`;
  el.dataset['pin'] = pin.id;
  const label = document.createElement('span');
  label.className = 'rm-pin__l';
  const name = document.createElement('bdi');
  name.textContent = pin.label;
  label.append(name);
  if (pin.sub !== undefined) {
    const sub = document.createElement('small');
    const words = document.createElement('bdi'); // the map is left to right in Urdu too
    words.textContent = pin.sub;
    sub.append(words);
    label.append(sub);
  }
  el.append(label);
  if (pin.trip_id !== undefined && onPin !== undefined) el.addEventListener('click', () => onPin(pin.trip_id!));
  return el;
}

const feature = (geometry: object, properties: object = {}) => ({ type: 'Feature' as const, properties, geometry }) as never;

export default function MapCanvas(p: MapCanvasProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<GlMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const last = useRef(p);
  last.current = p;

  useEffect(() => {
    let made: GlMap;
    try {
      made = new GlMap({ container: box.current!, style: style(p.language), center: [74.35, 31.5], zoom: 11, minZoom: 8, maxZoom: 18, attributionControl: false, dragRotate: false, pitchWithRotate: false, renderWorldCopies: false });
    } catch {
      last.current.onFail();
      return;
    }
    made.touchZoomRotate.disableRotation();
    made.on('load', () => {
      made.addSource('trail', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      made.addLayer({ id: 'trail', type: 'line', source: 'trail', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1b57c0', 'line-width': 6 } });
      // GH-4: a position another app made up
      made.addLayer({ id: 'mock', type: 'circle', source: 'trail', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': '#c62828', 'circle-radius': 6, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
      setMap(made);
    });
    return () => {
      setMap(null);
      made.remove();
    };
  }, [p.language]);

  useEffect(() => {
    if (map === null) return;
    for (const m of markers.current) m.remove();
    markers.current = p.pins.map((pin) => new Marker({ element: pinElement(pin, last.current.onPin) }).setLngLat([pin.lng, pin.lat]).addTo(map));
  }, [map, p.pins]);

  useEffect(() => {
    if (map === null) return;
    const line = p.line ?? [];
    map.getSource<GeoJSONSource>('trail')!.setData({
      type: 'FeatureCollection',
      features: [
        ...line.filter((s) => s.length > 1).map((s) => feature({ type: 'LineString', coordinates: s.map((x) => [x.lng, x.lat]) })),
        ...line.flat().filter((x) => x.mock === true).map((x) => feature({ type: 'Point', coordinates: [x.lng, x.lat] })),
      ],
    });
  }, [map, p.line]);

  const focusKey = p.focus == null ? '' : `${p.focus.lat},${p.focus.lng}`;
  useEffect(() => {
    if (map === null) return;
    const { pins, line, focus } = last.current;
    if (focus != null) return void map.easeTo({ center: [focus.lng, focus.lat], zoom: Math.max(map.getZoom(), 14) });
    const all: LatLng[] = [...pins, ...(line ?? []).flat()];
    if (all.length === 0) return;
    const bounds = all.reduce((b, x) => b.extend([x.lng, x.lat]), new LngLatBounds());
    // room at the right for the labels
    map.fitBounds(bounds, { padding: { top: 60, bottom: 60, left: 40, right: Math.min(180, map.getContainer().clientWidth * 0.3) }, maxZoom: 15, animate: false });
  }, [map, p.fitKey, focusKey, p.pins.length === 0]);

  return (
    <div className="rm-map" data-map={map === null ? 'loading' : 'ready'}>
      <div ref={box} className="rm-map__gl" role="region" aria-label={t('dl.map.title')} dir="ltr" />
      <div className="rm-map__zoom" dir="ltr">
        <button type="button" className="tk-btn" aria-label={t('dl.map.closer')} onClick={() => map?.zoomIn()}>
          +
        </button>
        <button type="button" className="tk-btn" aria-label={t('dl.map.wider')} onClick={() => map?.zoomOut()}>
          −
        </button>
      </div>
      <small className="rm-map__by" dir="ltr">
        © OpenStreetMap
      </small>
    </div>
  );
}
