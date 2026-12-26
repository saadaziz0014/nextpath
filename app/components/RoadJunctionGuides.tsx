'use client';

import { memo, useMemo } from 'react';
import { Layer, Marker, Source } from 'react-map-gl';
import { along, lineString } from '@turf/turf';
import type { FeatureCollection, LineString, Point } from 'geojson';
import type { JunctionExit } from '@/lib/roadNetwork';

const TURN_LABELS = { left: '← A', straight: '↑ Enter', right: 'D →' };
const TURN_LABEL_DISTANCE_KM = .014;

export default memo(function RoadJunctionGuides({ exits, compact = false, freeSteering = false, onChooseExit }: {
  exits: JunctionExit[] | null; compact?: boolean; freeSteering?: boolean; onChooseExit?: (edgeId: string) => void;
}) {
  const turns = useMemo<FeatureCollection<LineString | Point> | null>(() => exits?.length ? {
    type: 'FeatureCollection',
    features: exits.flatMap(exit => {
      const line = lineString(exit.path, { selected: exit.selected });
      if (compact || !exit.turns.length) return [line];
      const label = along(line, TURN_LABEL_DISTANCE_KM);
      label.properties = { keys: exit.turns.map(turn => freeSteering && turn === 'straight' ? '↑ W' : TURN_LABELS[turn]).join(' / '), selected: exit.selected };
      return [line, label];
    }),
  } : null, [exits, compact, freeSteering]);

  if (!turns) return null;
  return <><Source id="road-junction" type="geojson" data={turns}>
    <Layer id="road-junction-outline" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#fff', 'line-width': compact ? 5 : 11 }} />
    <Layer id="road-junction-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': ['case', ['get', 'selected'], '#b64f00', '#007c78'], 'line-width': compact ? 3 : 7 }} />
    {!compact && <Layer id="road-junction-keys" type="symbol" filter={['==', ['geometry-type'], 'Point']}
      layout={{ 'text-field': ['get', 'keys'], 'text-size': 14, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .55, 'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport' }}
      paint={{ 'text-color': '#fff', 'text-halo-color': ['case', ['get', 'selected'], '#803707', '#10413f'], 'text-halo-width': 2.5 }} />}
  </Source>
  {onChooseExit && exits?.filter(exit => !exit.turns.length && !exit.selected).map(exit => {
    const [longitude, latitude] = along(lineString(exit.path), .035).geometry.coordinates;
    const label = exit.roadName === 'Unnamed road' ? 'Take exit' : `Take exit to ${exit.roadName}`;
    return <Marker key={exit.edgeId} longitude={longitude} latitude={latitude} anchor="bottom">
      <button type="button" aria-label={label} title={label} onClick={() => onChooseExit(exit.edgeId)}
        className="min-h-9 whitespace-nowrap rounded-lg border border-white bg-teal-800 px-2 text-xs font-semibold text-white shadow-md hover:bg-teal-700">Take exit</button>
    </Marker>;
  })}
  </>;
});
