'use client';

import { useId } from 'react';
import { useMobileLayout } from '@/app/hooks/useMobileLayout';
import { Pause, Play, RotateCcw, LocateFixed, BusFront, Car, Film, ChevronDown, ChevronUp, Volume2, VolumeX } from 'lucide-react';
import { SPEED_OPTIONS, type PlaybackSpeed } from '@/lib/routeData';
import type { DrivingRoute } from '@/lib/routes';
import { TURN_SELECTION_METERS, type Turn } from '@/lib/roadNetwork';
import type { DriveKey } from '@/lib/driving';
import type { RoadCameraView } from '@/lib/drivingCamera';
import type { SimulationMode } from '@/app/hooks/useVehicleSimulation';
import { ROAD_LEVEL_PRESENTATION, type RoadLevel } from '@/lib/roadLevel';
import RoadLevelIndicator from './RoadLevelIndicator';
interface Props {
  coach: boolean;
  expanded: boolean; onExpanded: (expanded: boolean) => void;
  cameraView: RoadCameraView; onCameraView?: (view: RoadCameraView) => void;
  freeDriving: boolean; freeSteering: boolean; onToggleFreeSteering?: () => void; dashboardSpeed: boolean;
  roadLevel: RoadLevel | null;
  openTurns: Turn[]; junctionHint: string; roadName: string; roadsReady: boolean; onStraight: () => void;
  mode: SimulationMode; active: boolean; speed: PlaybackSpeed; ready: boolean; following: boolean;
  route: DrivingRoute | null; speedKmh: number; traveledKm: number; remainingKm: number | null; progress: number; arrived: boolean; position: [number, number];
  onMode: (mode: SimulationMode) => void; onToggle: () => void; onReset: () => void;
  onSpeed: (speed: PlaybackSpeed) => void; onFollow: () => void; onKey: (key: DriveKey, pressed: boolean) => void;
  voiceEnabled: boolean; voiceError: string; onVoice: () => void;
}
function DriveButton({ driveKey, label, disabled, onKey }: { driveKey: DriveKey; label: string; disabled: boolean; onKey: Props['onKey'] }) {
  const arrow = driveKey === 'w' ? '▲' : driveKey === 's' ? '▼' : driveKey === 'a' ? '◀' : '▶';
  return <button disabled={disabled} aria-label={label} className="flex h-9 w-12 flex-col items-center justify-center touch-none select-none rounded-lg border border-slate-600 bg-slate-800 text-xs font-bold text-slate-200 hover:border-sky-400 active:bg-sky-500 active:text-slate-950 disabled:opacity-40"
    onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); onKey(driveKey, true); }}
    onPointerUp={() => onKey(driveKey, false)} onPointerCancel={() => onKey(driveKey, false)} onLostPointerCapture={() => onKey(driveKey, false)}
    onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); if (!event.repeat) onKey(driveKey, true); } }}
    onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') onKey(driveKey, false); }}
    onBlur={() => onKey(driveKey, false)}>
    <span className="text-[10px] leading-tight text-sky-400">{arrow}</span>
    <span className="leading-none">{driveKey.toUpperCase()}</span>
  </button>;
}
export default function PlaybackControls(props: Props) {
  const { mode, active, speed, ready, following, route, speedKmh, dashboardSpeed, traveledKm, remainingKm, progress, arrived, position, onMode, onToggle, onReset, onSpeed, onFollow, onKey, freeDriving, freeSteering, onToggleFreeSteering, openTurns, junctionHint, roadName, roadsReady, onStraight } = props;
  const mobile = useMobileLayout();
  const { expanded, onExpanded, cameraView, onCameraView, voiceEnabled, voiceError, onVoice } = props;
  const VehicleIcon = props.coach ? BusFront : Car;
  const followLabel = props.coach ? 'Follow bus' : 'Follow car';
  const voiceLabel = voiceEnabled ? 'Mute voice directions' : 'Turn on voice directions';
  const detailsId = useId();
  const voiceButton = <button type="button" onClick={onVoice} aria-label={voiceLabel} title={voiceError || voiceLabel} aria-pressed={voiceEnabled} className={`road-control-button rounded-lg border ${voiceEnabled ? 'border-sky-400 text-sky-300' : 'border-slate-600 text-slate-400'}`}>
    {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
  </button>;
  const hasJourney = !!route || freeDriving;
  const playLabel = active ? (mode === 'drive' ? 'Pause driving' : 'Pause playback') : mode === 'drive' ? 'Resume driving' : 'Play route';

  return <section aria-label="Driving controls">
    {!expanded && !dashboardSpeed && mode === 'drive' && hasJourney && (!roadsReady || junctionHint || openTurns.includes('straight')) && <div className="road-junction-status glass flex w-fit items-center gap-2 rounded-xl px-2.5 text-xs text-slate-200">
      <p className="py-2">{roadsReady ? junctionHint : 'Loading connected roads…'}</p>
      {openTurns.includes('straight') && <button type="button" onClick={onStraight} disabled={!ready || !active} className="rounded-lg px-2 text-sky-300 disabled:opacity-40">Straight</button>}
    </div>}
    <div id={detailsId} hidden={!expanded} className="road-sidebar-panel glass overflow-y-auto overscroll-contain rounded-2xl p-3">
      {onCameraView && <div role="group" aria-label="Driving camera" className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-950/60 p-1">
        {(['map', 'cockpit'] as const).map(view => <button key={view} type="button" aria-pressed={following && cameraView === view} onClick={() => { onCameraView(view); onExpanded(false); }} className="rounded-lg px-2 py-2 text-xs font-semibold text-slate-300 aria-pressed:bg-slate-700 aria-pressed:text-sky-200">{view === 'cockpit' ? 'Cockpit' : 'Map view'}</button>)}
      </div>}
      <div className="mb-3 flex items-center justify-between gap-1">
        <div className="grid flex-1 grid-cols-2 gap-1 rounded-xl bg-slate-950/60 p-1">
          <button aria-pressed={mode === 'drive'} onClick={() => onMode('drive')} className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-semibold ${mode === 'drive' ? 'bg-slate-700 text-sky-300' : 'text-slate-400'}`}><VehicleIcon size={15} aria-hidden="true" />Manual drive</button>
          <button disabled={!route} aria-pressed={mode === 'playback'} onClick={() => onMode('playback')} className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-semibold disabled:opacity-30 ${mode === 'playback' ? 'bg-slate-700 text-sky-300' : 'text-slate-400'}`}><Film size={15} />Route playback</button>
        </div>
      </div>
      {onToggleFreeSteering && route && mode === 'drive' && <button type="button" aria-pressed={freeSteering} onClick={onToggleFreeSteering}
        className="mb-3 w-full rounded-lg border border-slate-600 px-3 py-2 text-left text-xs font-semibold text-slate-200 aria-pressed:border-sky-400 aria-pressed:bg-sky-950 aria-pressed:text-sky-200">Free steering</button>}
      <div className="mb-3 flex items-center justify-between gap-3">
        <div><p className="text-xs text-slate-400">{!hasJourney ? 'Choose free drive or build a route' : arrived ? 'Destination reached' : mode === 'drive' ? !roadsReady ? 'Loading connected roads…' : active ? 'You are at the wheel' : 'Driving paused' : active ? 'Following the road' : 'Playback paused'}</p>{dashboardSpeed && mobile && <p className="mt-1 text-lg font-semibold tabular-nums">{Math.abs(speedKmh).toFixed(0)} <span className="text-xs font-normal text-slate-400">km/h</span></p>}</div>
        {hasJourney && <div className="text-right" aria-label="Distance covered"><p className="text-xs text-slate-400">Distance covered</p><p className="mt-1 text-xl font-semibold tabular-nums text-sky-300">{traveledKm.toFixed(2)} <span className="text-xs font-normal text-slate-400">km</span></p>{remainingKm !== null && <p className="mt-1 text-[11px] text-slate-400">{remainingKm < 1 ? `${Math.round(remainingKm * 1000)} m` : `${remainingKm.toFixed(1)} km`} to destination <span className="text-[10px]">{mode === 'drive' ? '(direct)' : '(road)'}</span></p>}</div>}
      </div>
      {mode === 'drive' && props.roadLevel && <RoadLevelIndicator level={props.roadLevel} />}
      {mode === 'drive' ? <div className="flex items-center justify-between gap-4">
        <div className="text-[11px] leading-5 text-slate-400">
          <p><b className="text-slate-200">W</b> accelerate · <b className="text-slate-200">S</b> brake / reverse</p>
          <p className="text-sky-300">{freeDriving ? 'Hold A / D to change lanes and steer at junctions.' :
            freeSteering ? 'Hold A / D to steer at junctions.' : `Choose a turn within ${TURN_SELECTION_METERS} m.`}</p>
        </div>
        <div className="hidden grid-cols-3 gap-1 min-[1024px]:grid">
          <div /><DriveButton driveKey="w" label="Accelerate (hold W)" disabled={!ready || !active} onKey={onKey} /><div />
          <DriveButton driveKey="a" label={freeSteering ? 'Steer left (hold A)' : 'Choose left turn (A)'} disabled={!ready || !active || (!freeSteering && !openTurns.includes('left'))} onKey={onKey} />
          <DriveButton driveKey="s" label="Brake or reverse (hold S)" disabled={!ready || !active} onKey={onKey} />
          <DriveButton driveKey="d" label={freeSteering ? 'Steer right (hold D)' : 'Choose right turn (D)'} disabled={!ready || !active || (!freeSteering && !openTurns.includes('right'))} onKey={onKey} />
        </div>
      </div> : <div>
        <div className="mb-2 flex justify-between text-xs text-slate-400"><span>Route completion</span><span>{progress.toFixed(1)}%</span></div><div role="progressbar" aria-label="Route completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(progress.toFixed(1))} className="h-1.5 overflow-hidden rounded-full bg-slate-700"><div className="h-full bg-sky-400" style={{ width: `${progress}%` }} /></div>
        <label htmlFor="speed" className="mt-3 flex justify-between text-xs text-slate-400">Playback speed<span>{speed}× · 60 km/h base</span></label><input id="speed" className="mt-2 w-full accent-sky-400" type="range" min={0} max={3} step={1} value={SPEED_OPTIONS.indexOf(speed)} onChange={event => onSpeed(SPEED_OPTIONS[Number(event.target.value)])} aria-valuetext={`${speed} times speed`} />
      </div>}
      {mode === 'drive' && hasJourney && <div className="mt-3 border-t border-slate-700 pt-2 text-xs"><div className="flex items-center justify-between gap-2"><p className="text-sky-300">{roadsReady ? junctionHint || 'Follow the road' : 'Loading connected roads…'}</p>{!freeSteering && <button disabled={!ready || !active || !openTurns.includes('straight')} onClick={onStraight} className="rounded border border-slate-600 px-2 py-1 text-slate-300 disabled:opacity-40">Straight</button>}</div>{roadName && <p className="mt-1 truncate text-slate-500">{roadName}</p>}</div>}
      {route && <div className="mt-3 flex items-center justify-between border-t border-slate-700 pt-2 text-xs text-slate-300 min-[481px]:hidden">Voice directions {voiceButton}</div>}
      {route && voiceError && <p role="status" className="mt-3 text-xs text-amber-300">{voiceError}</p>}
      {hasJourney && <p className="mt-3 text-[10px] tabular-nums text-slate-400">{position[1].toFixed(6)}, {position[0].toFixed(6)}</p>}
    </div>
    <div className="glass flex w-fit max-w-full items-center gap-1 rounded-xl p-1">
      {hasJourney && <>
        {!dashboardSpeed && <div className="road-toolbar-speed min-w-14 whitespace-nowrap px-1.5">
          <span className="text-lg font-bold tabular-nums">{Math.abs(speedKmh).toFixed(0)}</span>
          <span className="ml-1 text-[10px] text-slate-400">km/h</span>
        </div>}
        {props.roadLevel && props.roadLevel !== 'ground' && <p className="text-[10px] text-slate-300">{ROAD_LEVEL_PRESENTATION[props.roadLevel].label}</p>}
        <button disabled={!ready} onClick={onToggle} aria-label={playLabel} title={playLabel} className="road-control-button rounded-lg bg-sky-400 text-slate-950 hover:bg-sky-300 disabled:opacity-40">
          {active ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button disabled={!ready} onClick={onFollow} aria-label={followLabel} title={followLabel} aria-pressed={following} className={`road-control-button rounded-lg border ${following ? 'border-sky-400 text-sky-300' : 'border-slate-600 text-slate-400'}`}>
          <LocateFixed size={14} />
        </button>
        <button disabled={!ready} onClick={onReset} aria-label="Reset vehicle to start" title="Reset vehicle to start" className="road-control-button rounded-lg border border-slate-600 disabled:opacity-40"><RotateCcw size={14} /></button>
        {route && <span className="hidden min-[481px]:block">{voiceButton}</span>}
      </>}
      <button type="button" onClick={() => onExpanded(!expanded)} aria-expanded={expanded} aria-controls={detailsId} className="road-control-button gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-200 hover:bg-slate-700">
        Controls {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      </button>
    </div>
  </section>;
}
