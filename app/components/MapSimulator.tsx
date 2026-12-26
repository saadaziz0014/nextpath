'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, AlertTriangle } from 'lucide-react';
import PlaybackControls from './PlaybackControls';
import TouchDpad from './TouchDpad';
import RoutePlanner, { type Endpoint, type PlaceDraft } from './RoutePlanner';
import { useVehicleSimulation } from '@/app/hooks/useVehicleSimulation';
import { useNavigationVoice } from '@/app/hooks/useNavigationVoice';
import { DEFAULT_START, DEFAULT_END, fetchDrivingRoute, type DrivingRoute, type Place } from '@/lib/routes';
import type { Coordinate } from '@/lib/routeData';
import { currentLocation, LocationError } from '@/lib/geolocation';
import { approximateLocation } from '@/lib/ipLocation';
import { MOTORWAY_BUS_JOURNEYS, type MotorwayBusDirection } from '@/lib/motorwayBus';

// Server page/layout wrap this client-only WebGL boundary.
const MapCanvas = dynamic(() => import('./MapCanvas'), { ssr: false });
const RoadMiniMap = dynamic(() => import('./RoadMiniMap'), { ssr: false });
const draft = (place: Place): PlaceDraft => ({ query: place.label, place });

export default function MapSimulator({ motorwayBus = false }: { motorwayBus?: boolean }) {
  // Public pk.* token in .env.local; rebuild when changing deployment values.
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const validToken = !!token?.startsWith('pk.') && !token.includes('your_mapbox');
  const [route, setRoute] = useState<DrivingRoute | null>(null);
  const voice = useNavigationVoice(!!route);
  const [busDirection, setBusDirection] = useState<MotorwayBusDirection>('outbound');
  const [busFreeMode, setBusFreeMode] = useState(false);
  const busJourney = motorwayBus ? MOTORWAY_BUS_JOURNEYS[busDirection] : null;
  const initialStart = motorwayBus ? MOTORWAY_BUS_JOURNEYS.outbound.start : DEFAULT_START;
  const simulation = useVehicleSimulation(voice, initialStart, motorwayBus);
  const { attachMap, attachSteeringWheel, stop, explore, suspend, relocate, configureRoute, focusPlace, startFreeDrive, freeDriving, freeSteering, chooseTurn } = simulation;
  const [start, setStart] = useState<PlaceDraft>(draft(initialStart));
  const [end, setEnd] = useState<PlaceDraft>(draft(busJourney?.end ?? DEFAULT_END));
  const [sidebar, setSidebar] = useState<'journey' | 'controls' | null>(motorwayBus ? 'journey' : null);
  const [fullMapOpen, setFullMapOpen] = useState(false);
  const [picking, setPicking] = useState<Endpoint | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const pickingRef = useRef<Endpoint | null>(null);
  const startRef = useRef<PlaceDraft>(draft(initialStart));
  const requestRef = useRef<AbortController | null>(null);
  const locationRequestRef = useRef<AbortController | null>(null);
  const [locating, setLocating] = useState<Endpoint | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [fallbackEndpoint, setFallbackEndpoint] = useState<Endpoint | null>(null);
  const cancelLocation = useCallback(() => {
    locationRequestRef.current?.abort(); locationRequestRef.current = null;
    setLocating(null); setLocationError(null); setFallbackEndpoint(null);
  }, []);

  useEffect(() => () => {
    requestRef.current?.abort();
    locationRequestRef.current?.abort(); locationRequestRef.current = null;
  }, []);
  useEffect(() => { suspend(fullMapOpen || loadingRoute || picking !== null || !!mapError); }, [fullMapOpen, loadingRoute, picking, mapError, suspend]);
  const showFullMap = useCallback((open: boolean) => {
    if (open) suspend(true);
    setFullMapOpen(open);
  }, [suspend]);
  const cancelRequest = useCallback(() => { requestRef.current?.abort(); requestRef.current = null; setLoadingRoute(false); }, []);
  const onFailure = useCallback((message: string) => { stop(); setFullMapOpen(false); setMapError(message); }, [stop]);
  const onReady = useCallback((map: Parameters<typeof attachMap>[0]) => { attachMap(map); setMapError(null); }, [attachMap]);
  const onPick = useCallback((endpoint: Endpoint | null) => {
    cancelLocation();
    pickingRef.current = endpoint; setPicking(endpoint);
    if (endpoint) { explore(); suspend(true); }
  }, [cancelLocation, explore, suspend]);

  const selectPlace = useCallback((endpoint: Endpoint, place: Place, focus = true) => {
    cancelLocation();
    cancelRequest(); setRouteError(null); setRoute(null);
    pickingRef.current = null; setPicking(null);
    // Free drive has no route to invalidate: keep the session alive when an
    // endpoint changes. A new start restarts the drive there; a destination is
    // kept for a later build instead of silently ending the drive.
    if (freeDriving && endpoint === 'start') { startRef.current = draft(place); setStart(draft(place)); startFreeDrive(place); return; }
    if (freeDriving && endpoint === 'end') { setEnd(draft(place)); return; }
    if (endpoint === 'start') { startRef.current = draft(place); setStart(draft(place)); relocate(place); }
    else { setEnd(draft(place)); relocate(startRef.current.place ?? DEFAULT_START); }
    if (focus) focusPlace(place);
  }, [cancelLocation, cancelRequest, relocate, focusPlace, startFreeDrive, freeDriving]);
  const applyLocation = useCallback((endpoint: Endpoint, place: Place) => {
    try { selectPlace(endpoint, place); }
    catch { setFallbackEndpoint(endpoint); setLocationError('Your location was found, but the map could not start there. Try again, search or pick on the map.'); }
  }, [selectPlace]);
  const useLocation = async (endpoint: Endpoint) => {
    cancelLocation();
    if (!window.isSecureContext) { setFallbackEndpoint(endpoint); setLocationError('Location requires HTTPS or localhost. Open NextPath on a secure address to use your location.'); return; }
    if (!navigator.geolocation) { setFallbackEndpoint(endpoint); setLocationError('This browser does not support location. Use an approximate location or search for a place.'); return; }
    const controller = new AbortController();
    locationRequestRef.current = controller; setLocating(endpoint);
    const aborted = (failure: unknown) => failure instanceof DOMException && failure.name === 'AbortError';
    let place: Place | null = null;
    let deviceMessage = '';
    let approximateTried = false;
    try {
      place = await currentLocation(navigator.geolocation, controller.signal);
    } catch (failure) {
      if (locationRequestRef.current !== controller || aborted(failure)) return;
      deviceMessage = failure instanceof Error ? failure.message : 'Unable to find your location.';
      // A denied permission is the driver's decision, so only other device
      // failures fall back to a city-level lookup without another click.
      if (!(failure instanceof LocationError) || failure.reason !== 'denied') {
        approximateTried = true;
        try { place = await approximateLocation(controller.signal); }
        catch (network) { if (locationRequestRef.current !== controller || aborted(network)) return; }
      }
    }
    if (locationRequestRef.current !== controller) return;
    locationRequestRef.current = null; setLocating(null);
    if (place) { applyLocation(endpoint, place); return; }
    setFallbackEndpoint(endpoint);
    setLocationError(approximateTried ? `${deviceMessage} Approximate location is also unavailable.` : deviceMessage || 'Use an approximate location, search, or pick on the map.');
  };
  const useApproximate = async (endpoint: Endpoint) => {
    cancelLocation();
    const controller = new AbortController();
    locationRequestRef.current = controller; setLocating(endpoint);
    let place: Place | null = null;
    try { place = await approximateLocation(controller.signal); }
    catch (failure) {
      if (locationRequestRef.current !== controller) return;
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) setLocationError(failure instanceof Error ? failure.message : 'Approximate location is unavailable. Search for a place or pick on the map.');
    }
    if (locationRequestRef.current !== controller) return;
    locationRequestRef.current = null; setLocating(null);
    if (place) { applyLocation(endpoint, place); return; }
    setFallbackEndpoint(endpoint);
  };
  const mapPick = useCallback((coordinate: Coordinate) => {
    const endpoint = pickingRef.current;
    if (endpoint) selectPlace(endpoint, { label: `${coordinate[1].toFixed(5)}, ${coordinate[0].toFixed(5)}`, coordinate }, false);
  }, [selectPlace]);
  const edit = (endpoint: Endpoint, query: string) => {
    cancelLocation();
    cancelRequest(); setRouteError(null);
    if (endpoint === 'start') { startRef.current = { query, place: null }; setStart({ query, place: null }); }
    else setEnd({ query, place: null });
  };
  const build = async () => {
    if (busFreeMode || !start.place || !end.place || !token || !simulation.ready) return;
    cancelRequest(); onPick(null); suspend(true);
    const controller = new AbortController(); requestRef.current = controller;
    setLoadingRoute(true); setRouteError(null);
    try {
      const result = await fetchDrivingRoute(busJourney?.start ?? start.place, busJourney?.end ?? end.place, token, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]), busJourney?.via);
      if (controller.signal.aborted) return;
      setRoute(result); setStart(draft(result.start)); startRef.current = draft(result.start); setEnd(draft(result.end));
      configureRoute(result);
    } catch (failure) {
      if (!controller.signal.aborted) setRouteError(failure instanceof Error && failure.name === 'TimeoutError' ? 'Route request timed out. Please try again.' : failure instanceof Error ? failure.message : 'Unable to build route.');
    } finally {
      if (requestRef.current === controller) { requestRef.current = null; setLoadingRoute(false); }
    }
  };
  const freeDrive = () => {
    if (!start.place || !simulation.ready) return;
    cancelRequest(); setRouteError(null); setRoute(null); onPick(null);
    startFreeDrive(start.place);
  };
  const preset = () => {
    cancelRequest(); setRouteError(null); setRoute(null); onPick(null);
    const example = { label: 'Karachi · example destination', coordinate: [67.0099, 24.8607] as Coordinate };
    startRef.current = draft(DEFAULT_START); setStart(draft(DEFAULT_START)); setEnd(draft(example)); relocate(DEFAULT_START);
  };
  const changeBusDirection = (direction: MotorwayBusDirection) => {
    const journey = MOTORWAY_BUS_JOURNEYS[direction];
    cancelRequest();
    setRouteError(null);
    setRoute(null);
    setBusDirection(direction);
    startRef.current = draft(journey.start);
    setStart(startRef.current);
    setEnd(draft(journey.end));
    relocate(journey.start);
  };
  const changeBusMode = (free: boolean) => {
    if (free === busFreeMode || !busJourney) return;
    onPick(null);
    if (!free) {
      setBusFreeMode(false);
      changeBusDirection(busDirection);
      return;
    }
    cancelRequest();
    setRouteError(null);
    setBusFreeMode(true);
    const position = simulation.continueFreeDrive();
    setRoute(null);
    if (position) {
      startRef.current = draft({ label: 'Current position', coordinate: position });
      setStart(startRef.current);
      setSidebar(null);
    }
  };

  const usable = simulation.ready && !mapError && !loadingRoute && picking === null;
  const showMiniMap = usable && (!!route || freeDriving);
  const hasVehicle = usable && (simulation.telemetry.roadsReady || (!!route && simulation.mode === 'playback'));
  const showDrivingView = hasVehicle && simulation.following;
  const cockpit = showDrivingView && simulation.cameraView === 'cockpit';
  const driveStraight = useCallback(() => chooseTurn(null), [chooseTurn]);
  return <div data-road-simulator className="relative h-dvh min-h-[540px] w-full overflow-hidden bg-slate-950">
    {validToken && <MapCanvas token={token!} route={route} start={showDrivingView ? null : route?.start ?? start.place} end={freeDriving || busFreeMode ? null : route?.end ?? end.place} picking={!!picking} cockpit={cockpit} freeSteering={freeSteering} junctionExits={showDrivingView ? simulation.junctionExits : null} onReady={onReady} onFailure={onFailure} onInteraction={explore} onPick={mapPick} onChooseExit={simulation.active && simulation.canChooseBranch ? simulation.chooseExit : undefined} />}
    {cockpit && <div className="road-cockpit">
      <div className="road-cockpit-roof" aria-hidden="true" />
      <div className="road-cockpit-dash" aria-hidden="true" />
      <div className="road-cockpit-wheel" ref={attachSteeringWheel} aria-hidden="true"><span /></div>
      <div className="road-cockpit-speed" role="group" aria-label="Dashboard speed">
        <span className="road-cockpit-speed-number">{Math.abs(simulation.telemetry.speedKmh).toFixed(0)}</span>
        <span className="road-cockpit-speed-unit">km/h</span>
        {simulation.telemetry.speedKmh < -.5 && <span className="road-cockpit-reverse" aria-label="Reverse">R</span>}
      </div>
    </div>}
    {validToken && showMiniMap && <RoadMiniMap token={token!} longitude={simulation.telemetry.position[0]} latitude={simulation.telemetry.position[1]} heading={simulation.telemetry.heading}
      route={route} exits={simulation.junctionExits} cockpit={cockpit} expanded={fullMapOpen} onExpanded={showFullMap} junctionHint={simulation.telemetry.navigationHint || (cockpit ? simulation.telemetry.junctionHint : undefined)}
      onStraight={cockpit && simulation.active && simulation.telemetry.openTurns.includes('straight') ? driveStraight : undefined} />}
    <div className="road-sidebar">
      <RoutePlanner busJourney={motorwayBus ? { direction: busDirection, onDirectionChange: changeBusDirection, freeMode: busFreeMode, onModeChange: changeBusMode } : undefined} expanded={sidebar === 'journey'} onExpanded={open => setSidebar(open ? 'journey' : null)} locating={locating} locationError={locationError} onUseLocation={useLocation} fallbackEndpoint={fallbackEndpoint} onApproximate={useApproximate} getSearchProximity={simulation.getSearchProximity} token={token ?? ''} start={start} end={end} picking={picking} loading={loadingRoute} ready={simulation.ready && !mapError} error={routeError} hasRoute={!!route} onFreeDrive={freeDrive} onEdit={edit} onSelect={selectPlace} onPick={onPick} onBuild={build} onPreset={preset} onOverview={() => { setSidebar(null); simulation.overview(); }} />
      <PlaybackControls coach={motorwayBus} expanded={sidebar === 'controls'} onExpanded={open => setSidebar(open ? 'controls' : null)} cameraView={simulation.cameraView} onCameraView={hasVehicle && !motorwayBus ? simulation.setCameraView : undefined} mode={simulation.mode} active={simulation.active} speed={simulation.speed} ready={usable && (simulation.mode === 'playback' ? !!route : simulation.telemetry.roadsReady)} freeDriving={freeDriving} freeSteering={freeSteering} onToggleFreeSteering={motorwayBus ? simulation.toggleFreeSteering : undefined} dashboardSpeed={cockpit} following={simulation.following} route={route} {...simulation.telemetry} onMode={simulation.setMode} onToggle={simulation.toggle} onReset={simulation.reset} onSpeed={simulation.setSpeed} onFollow={simulation.follow} onKey={simulation.setKey} onStraight={driveStraight} voiceEnabled={voice.enabled} voiceError={voice.error} onVoice={voice.toggle} />
    </div>
    {!simulation.ready && validToken && !mapError && <div role="status" className="absolute inset-0 flex items-center justify-center bg-slate-950/60"><div className="flex items-center gap-3 rounded-xl bg-slate-900 p-5"><LoaderCircle className="animate-spin text-sky-400" />Loading street map…</div></div>}
    {(!validToken || mapError) && <div role="alert" className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/90 px-6"><div className="max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6"><AlertTriangle className="mb-3 text-amber-400" /><h2 className="text-lg font-semibold">{validToken ? 'Unable to load the map' : 'Connect your Mapbox account'}</h2><p className="mt-2 text-sm text-slate-400">{validToken ? 'Check your connection, token permissions and allowed URLs, then reload.' : 'Set NEXT_PUBLIC_MAPBOX_TOKEN to a public pk.* token in .env.local and restart the server.'}</p>{mapError && <p className="mt-3 break-words text-xs text-slate-500">{mapError}</p>}{validToken && <button onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950">Retry</button>}</div></div>}
    {usable && simulation.active && simulation.mode === 'drive' && <TouchDpad mode="road" active={simulation.active} onAccelerate={pressed => simulation.setKey('w', pressed)} onBrake={pressed => simulation.setKey('s', pressed)}
      onSteer={freeSteering ? (direction, pressed) => simulation.setKey(direction === 'left' ? 'a' : 'd', pressed) : undefined}
      onLeft={() => simulation.chooseTurn('left')} onRight={() => simulation.chooseTurn('right')}
      leftDisabled={!simulation.telemetry.roadsReady || (!freeSteering && !simulation.telemetry.openTurns.includes('left'))}
      rightDisabled={!simulation.telemetry.roadsReady || (!freeSteering && !simulation.telemetry.openTurns.includes('right'))} />}
  </div>;
}







