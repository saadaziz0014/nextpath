'use client';

import { memo, useState } from 'react';
import Map, { Layer, Marker, Source } from 'react-map-gl';
import { Navigation2 } from 'lucide-react';
import type { RoadCameraView } from '@/lib/drivingCamera';
import type { JunctionExit } from '@/lib/roadNetwork';
import type { DrivingRoute } from '@/lib/routes';
import RoadJunctionGuides from './RoadJunctionGuides';

interface Props {
  token: string;
  longitude: number;
  latitude: number;
  heading: number;
  route: DrivingRoute | null;
  exits: JunctionExit[];
  cameraView: RoadCameraView;
  following: boolean;
  onCameraView: (view: RoadCameraView) => void;
}

export default memo(function RoadMiniMap({ token, longitude, latitude, heading, route, exits, cameraView, following, onCameraView }: Props) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  return <aside className="road-minimap overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-xl" aria-label="Mini-map">
    <div className="road-minimap-map relative bg-slate-900">
      <Map mapboxAccessToken={token} mapStyle="mapbox://styles/mapbox/light-v11" interactive={false}
        longitude={longitude} latitude={latitude} zoom={16.8} pitch={0} bearing={0} style={{ width: '100%', height: '100%' }}
        onLoad={() => setStatus('ready')} onError={() => setStatus(current => current === 'ready' ? current : 'unavailable')}>
        {route && <Source id="mini-route" type="geojson" data={route.feature}>
          <Layer id="mini-route-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#0284c7', 'line-width': 3 }} />
        </Source>}
        <RoadJunctionGuides exits={exits} compact />
        <Marker longitude={longitude} latitude={latitude} rotation={heading} rotationAlignment="map" anchor="center">
          <span role="img" aria-label="Your position and heading" className="road-minimap-car flex items-center justify-center rounded-full border-2 border-white bg-sky-700 text-white shadow-md"><Navigation2 size={13} fill="currentColor" /></span>
        </Marker>
      </Map>
      {status === 'ready' ? <span aria-label="North is up" className="pointer-events-none absolute right-2 top-2 rounded bg-slate-950 px-1.5 py-0.5 text-[10px] font-bold text-white">N</span> :
        <p role="status" className="absolute inset-0 grid place-items-center bg-slate-900 px-2 text-center text-xs text-slate-300">{status === 'loading' ? 'Loading mini-map…' : 'Mini-map unavailable'}</p>}
    </div>
    <div role="group" aria-label="Driving camera" className="grid grid-cols-2 gap-1 p-1">
      {(['cockpit', 'chase'] as const).map(view => <button key={view} type="button" aria-pressed={following && cameraView === view}
        onClick={() => onCameraView(view)} className="rounded-lg px-1 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 aria-pressed:bg-slate-700 aria-pressed:text-sky-200">
        {view === 'cockpit' ? 'Cockpit' : 'Chase'}
      </button>)}
    </div>
  </aside>;
});
