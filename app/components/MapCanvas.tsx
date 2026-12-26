'use client';

import { memo, useRef, useState } from 'react';
import Map, { Layer, Source, Marker, NavigationControl, ScaleControl, type MapRef } from 'react-map-gl';
import type { Map as MapboxMap } from 'mapbox-gl';
import type { Coordinate } from '@/lib/routeData';
import { DEFAULT_START, type DrivingRoute, type Place } from '@/lib/routes';
import { ROAD_OVERVIEW_CAMERA } from '@/lib/drivingCamera';
import type { JunctionExit } from '@/lib/roadNetwork';
import RoadJunctionGuides from './RoadJunctionGuides';

interface Props {
  token: string; route: DrivingRoute | null; start: Place | null; end: Place | null; picking: boolean; cockpit: boolean; freeSteering: boolean; junctionExits: JunctionExit[] | null;
  onReady: (map: MapboxMap) => void; onFailure: (message: string) => void;
  onInteraction: () => void; onPick: (coordinate: Coordinate) => void;
  onChooseExit?: (edgeId: string) => void;
}
// Memoized map remains isolated from the 10Hz telemetry panel.
export default memo(function MapCanvas({ token, route, start, end, picking, cockpit, freeSteering, junctionExits, onReady, onFailure, onInteraction, onPick, onChooseExit }: Props) {
  const ref = useRef<MapRef>(null);
  const [buildings, setBuildings] = useState<{ source: string; beforeId?: string } | null>(null);
  return <Map ref={ref} mapboxAccessToken={token} mapStyle="mapbox://styles/mapbox/streets-v12" projection={{ name: 'mercator' }} maxZoom={24}
    scrollZoom={!cockpit} touchZoomRotate={!cockpit} doubleClickZoom={!cockpit} pitchWithRotate={false} touchPitch={false}
    initialViewState={{ longitude: (start ?? DEFAULT_START).coordinate[0], latitude: (start ?? DEFAULT_START).coordinate[1], ...ROAD_OVERVIEW_CAMERA }}
    style={{ width: '100%', height: '100%' }} cursor={picking ? 'crosshair' : 'grab'}
    onLoad={() => {
      const map = ref.current?.getMap();
      if (!map) return;
      const layers = map.getStyle().layers;
      const footprintLayer = layers.find(layer => layer.type === 'fill' && layer['source-layer'] === 'building');
      // Keep roads and labels prominent at navigation zoom.
      for (const layer of layers) {
        if (!('source-layer' in layer) || layer['source-layer'] !== 'building') continue;
        if (layer.type === 'fill') map.setPaintProperty(layer.id, 'fill-opacity', .2);
        if (layer.type === 'line') map.setPaintProperty(layer.id, 'line-opacity', .2);
      }
      if (footprintLayer?.type === 'fill') {
        const firstLabel = layers.find(layer => layer.type === 'symbol' && layer.layout?.['text-field']);
        setBuildings({ source: footprintLayer.source, beforeId: firstLabel?.id });
      }
      onReady(map);
    }}
    onError={event => onFailure(event.error.message)} onDragStart={onInteraction}
    onRotateStart={event => { if (event.originalEvent) onInteraction(); }}
    onClick={event => { if (picking) onPick([event.lngLat.lng, event.lngLat.lat]); }}
  >
    {cockpit && buildings && <Layer id="road-buildings" type="fill-extrusion" source={buildings.source} source-layer="building" beforeId={buildings.beforeId} minzoom={17.5}
      filter={['all', ['==', ['get', 'extrude'], 'true'], ['>', ['get', 'height'], 0]]}
      paint={{ 'fill-extrusion-color': '#bcb4aa', 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0], 'fill-extrusion-opacity': .9 }} />}
    {route && <Source id="journey" type="geojson" data={route.feature}>
      <Layer id="route-casing" type="line" beforeId={buildings?.beforeId} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#17476f', 'line-width': 8 }} />
      <Layer id="route-line" type="line" beforeId={buildings?.beforeId} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#2298d3', 'line-width': 5 }} />
    </Source>}
    <RoadJunctionGuides exits={junctionExits} freeSteering={freeSteering} onChooseExit={onChooseExit} />
    {start && <Marker longitude={start.coordinate[0]} latitude={start.coordinate[1]} anchor="bottom"><span role="img" aria-label="Start point" className="block rounded-full border-2 border-white bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white shadow-lg">A</span></Marker>}
    {end && <Marker longitude={end.coordinate[0]} latitude={end.coordinate[1]} anchor="bottom"><span role="img" aria-label="Destination point" className="block rounded-full border-2 border-white bg-rose-500 px-2 py-1 text-[10px] font-bold text-white shadow-lg">B</span></Marker>}
    {!cockpit && <><NavigationControl position="top-right" /><ScaleControl position="bottom-right" /></>}
  </Map>;
});
