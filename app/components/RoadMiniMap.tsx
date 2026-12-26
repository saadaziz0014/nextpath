'use client';

import { memo, useEffect, useId, useRef, useState, type Ref } from 'react';
import Map, { Layer, Marker, NavigationControl, ScaleControl, Source, type MapRef } from 'react-map-gl';
import { LocateFixed, Maximize2, Navigation2, X } from 'lucide-react';
import type { JunctionExit } from '@/lib/roadNetwork';
import type { DrivingRoute } from '@/lib/routes';
import RoadJunctionGuides from './RoadJunctionGuides';

interface PositionMapProps {
  token: string;
  longitude: number;
  latitude: number;
  heading: number;
  route: DrivingRoute | null;
  exits: JunctionExit[];
}

interface Props extends PositionMapProps {
  cockpit: boolean;
  expanded: boolean;
  onExpanded: (expanded: boolean) => void;
  junctionHint?: string;
  onStraight?: () => void;
}

function PositionMap({ token, longitude, latitude, heading, route, exits, expanded = false, mapRef }: PositionMapProps & {
  expanded?: boolean;
  mapRef?: Ref<MapRef>;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const view = { longitude, latitude, zoom: expanded ? 15.5 : 16.8, pitch: 0, bearing: 0 };
  return <div className="relative h-full bg-slate-900">
    <Map ref={mapRef} mapboxAccessToken={token}
      mapStyle={expanded ? 'mapbox://styles/mapbox/streets-v12' : 'mapbox://styles/mapbox/light-v11'}
      interactive={expanded} dragRotate={false} touchPitch={false}
      {...(expanded ? { initialViewState: view } : view)} style={{ width: '100%', height: '100%' }}
      onLoad={event => { event.target.touchZoomRotate.disableRotation(); setStatus('ready'); }}
      onError={() => setStatus(current => current === 'ready' ? current : 'unavailable')}>
      {route && <Source id="mini-route" type="geojson" data={route.feature}>
        <Layer id="mini-route-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#0284c7', 'line-width': expanded ? 5 : 3 }} />
      </Source>}
      <RoadJunctionGuides exits={exits} compact />
      <Marker longitude={longitude} latitude={latitude} rotation={heading} rotationAlignment="map" anchor="center">
        <span role="img" aria-label="Your position and heading" className="road-minimap-car flex items-center justify-center rounded-full border-2 border-white bg-sky-700 text-white shadow-md"><Navigation2 size={13} fill="currentColor" /></span>
      </Marker>
      {expanded && <><NavigationControl position="top-right" showCompass={false} /><ScaleControl position="bottom-right" /></>}
    </Map>
    {status === 'ready' && !expanded && <span aria-label="North is up" className="pointer-events-none absolute right-2 top-2 rounded bg-slate-950 px-1.5 py-0.5 text-[10px] font-bold text-white">N</span>}
    {status !== 'ready' && <p role="status" className="absolute inset-0 grid place-items-center bg-slate-900 px-2 text-center text-xs text-slate-300">{status === 'loading' ? 'Loading map…' : 'Map unavailable'}</p>}
  </div>;
}

function FullRoadMap({ id, onClose, ...position }: PositionMapProps & { id: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const mapRef = useRef<MapRef>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const close = () => {
    dialogRef.current?.close();
    onClose();
  };
  return <dialog id={id} ref={dialogRef} aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); close(); }}
    className="fixed inset-0 m-0 h-dvh w-screen max-h-none max-w-none overflow-hidden bg-slate-950 p-0 text-slate-100">
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-slate-700 px-3 py-2 sm:px-5">
        <h2 id={`${id}-title`} className="text-sm font-semibold sm:text-base">Journey map</h2>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => mapRef.current?.jumpTo({ center: [position.longitude, position.latitude] })}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-600 px-3 text-xs font-semibold hover:bg-slate-800">
            <LocateFixed size={16} aria-hidden="true" />Center on vehicle
          </button>
          <button type="button" autoFocus onClick={close}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-sky-400 px-3 text-xs font-semibold text-slate-950 hover:bg-sky-300">
            <X size={16} aria-hidden="true" />Close map
          </button>
        </div>
      </header>
      <div className="min-h-0 flex-1"><PositionMap {...position} mapRef={mapRef} expanded /></div>
    </div>
  </dialog>;
}

export default memo(function RoadMiniMap({ cockpit, expanded, onExpanded, junctionHint, onStraight, ...position }: Props) {
  const dialogId = useId();
  return <aside className={`road-minimap ${cockpit ? 'road-minimap-dashboard' : ''} overflow-hidden rounded-xl border border-slate-700 bg-slate-950 shadow-xl`} aria-label="Mini-map">
    <div className="road-minimap-map relative bg-slate-900">
      {!expanded && <PositionMap {...position} />}
      <button type="button" aria-label="Open full-screen map" aria-haspopup="dialog" aria-controls={expanded ? dialogId : undefined}
        onClick={() => onExpanded(true)} className="group absolute inset-x-0 top-0 bottom-6 z-10 cursor-zoom-in rounded-md focus-visible:outline-offset-[-3px]">
        <span className="absolute left-2 top-2 grid h-6 w-6 place-items-center rounded bg-slate-950 text-white group-hover:bg-sky-800">
          <Maximize2 size={14} aria-hidden="true" />
        </span>
      </button>
    </div>
    {(junctionHint || onStraight) && <div className="road-console-guidance">
      {junctionHint && <p>{junctionHint}</p>}
      {onStraight && <button type="button" onClick={onStraight} className="rounded-md border border-slate-600 px-2 text-sky-200">Straight</button>}
    </div>}
    {expanded && <FullRoadMap {...position} id={dialogId} onClose={() => onExpanded(false)} />}
  </aside>;
});
