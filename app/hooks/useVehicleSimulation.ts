'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import mapboxgl, { type Map as MapboxMap, type Marker } from 'mapbox-gl';
import { distance } from '@turf/turf';
import { RoadNetwork, TURN_CONTROLS, TURN_SELECTION_METERS, type RoadCursor, type Turn, type JunctionDecision, type JunctionExit } from '@/lib/roadNetwork';
import { DEFAULT_START, matchDrivingRoute, routeGuidance, sampleDrivingRoute, type DrivingRoute, type Place } from '@/lib/routes';
import { CENTERED_LANE_STEERING, heldSteering, isDrivingKey, nextSteeringWheel, nextVelocity, steerWithinRoad, type DriveKey, type RoadVehicleState, type SteeringDirection, type SteeringWheelState } from '@/lib/driving';
import { smoothBearing } from '@/lib/simulation';
import { roadCarSvg, roadVehicleWidthPixels, roadCoachSvg } from '@/lib/roadVehicle';
import type { PlaybackSpeed } from '@/lib/routeData';
import type { RoadLevel } from '@/lib/roadLevel';
import type { NavigationUpdate } from './useNavigationVoice';
import { cockpitCameraPadding, cockpitLookAheadHeading, drivingCameraPadding, drivingCameraOptions, COCKPIT_CAMERA, DRIVING_CAMERA_PITCH, ROAD_OVERVIEW_CAMERA, type RoadCameraView } from '@/lib/drivingCamera';

export type SimulationMode = 'drive' | 'playback';
const INITIAL_VEHICLE: RoadVehicleState = { position: DEFAULT_START.coordinate, heading: 180, velocity: 0, traveledKm: 0, routeKm: 0 };
interface Telemetry { roadLevel: RoadLevel | null; speedKmh: number; traveledKm: number; remainingKm: number | null; progress: number; arrived: boolean; position: [number, number]; heading: number; junctionHint: string; navigationHint: string; openTurns: Turn[]; roadName: string; roadsReady: boolean }
const INITIAL_TELEMETRY: Telemetry = { roadLevel: null, speedKmh: 0, traveledKm: 0, remainingKm: null, progress: 0, arrived: false, position: DEFAULT_START.coordinate, heading: INITIAL_VEHICLE.heading, junctionHint: '', navigationHint: '', openTurns: [], roadName: '', roadsReady: false };
const INITIAL_VIEWPORT = { width: 1280, height: 800, controlsTop: 400, controlsRight: 408, plannerBottom: 100 };

/** Both voice callbacks must be stable: the animation loop depends on them. */
interface NavigationListener { update: (state: NavigationUpdate) => void; reset: () => void }

export function useVehicleSimulation({ update: updateVoice, reset: resetVoice }: NavigationListener, startPlace = DEFAULT_START, coach = false) {
  const initialVehicle = { ...INITIAL_VEHICLE, position: startPlace.coordinate };
  const [freeDriving, setFreeDriving] = useState(false);
  const freeDriveRef = useRef(false);
  const [routeFreeSteering, setRouteFreeSteering] = useState(false);
  const routeFreeSteeringRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [mode, setModeState] = useState<SimulationMode>('drive');
  const [active, setActive] = useState(false);
  const [following, setFollowing] = useState(true);
  const [cameraView, setCameraViewState] = useState<RoadCameraView>('map');
  const [speed, setSpeedState] = useState<PlaybackSpeed>(1);
  const [telemetry, setTelemetry] = useState({ ...INITIAL_TELEMETRY, position: startPlace.coordinate });
  const [junctionExits, setJunctionExits] = useState<JunctionExit[]>([]);
  const [canChooseBranch, setCanChooseBranch] = useState(false);
  const junctionExitsKeyRef = useRef('[]');
  const mapRef = useRef<MapboxMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const steeringWheelElementRef = useRef<HTMLDivElement | null>(null);
  const steeringWheelRef = useRef<SteeringWheelState>({ angle: 0, roadTurn: 0 });
  const laneSteeringRef = useRef(CENTERED_LANE_STEERING);
  const stateRef = useRef<RoadVehicleState>(initialVehicle);
  const startRef = useRef<RoadVehicleState>(initialVehicle);
  const routeRef = useRef<DrivingRoute | null>(null);
  const routeDistanceRef = useRef(0);
  const networkRef = useRef(new RoadNetwork());
  const cursorRef = useRef<RoadCursor | null>(null);
  const decisionRef = useRef<JunctionDecision | null>(null);
  const blockedRef = useRef<string | null>(null);
  const roadCleanupRef = useRef<(() => void) | null>(null);
  const measureCameraRef = useRef<(() => void) | null>(null);
  const modeRef = useRef<SimulationMode>('drive');
  const activeRef = useRef(false);
  const followRef = useRef(true);
  const cameraViewRef = useRef(cameraView);
  const applyingCockpitRef = useRef(false);
  const defaultFieldOfViewRef = useRef(0);
  const cockpitHeadingRef = useRef(INITIAL_VEHICLE.heading);
  const speedRef = useRef<PlaybackSpeed>(1);
  const cameraHeadingRef = useRef(INITIAL_VEHICLE.heading);
  const zoomIntentUntilRef = useRef(0);
  const cameraLayoutRef = useRef({ map: drivingCameraPadding(INITIAL_VIEWPORT), cockpit: cockpitCameraPadding(INITIAL_VIEWPORT) });
  const keysRef = useRef(new Set<DriveKey>());
  const suspendedRef = useRef(false);
  const reducedRef = useRef(false);
  const lastTimeRef = useRef<number | null>(null);

  const clearInput = useCallback(() => {
    keysRef.current.clear();
    stateRef.current = { ...stateRef.current, velocity: 0 };
    steeringWheelRef.current.roadTurn = 0;
    lastTimeRef.current = null;
  }, []);

  const attachSteeringWheel = useCallback((element: HTMLDivElement | null) => {
    steeringWheelElementRef.current = element;
    element?.style.setProperty('--wheel-angle', `${steeringWheelRef.current.angle.toFixed(1)}deg`);
  }, []);

  const updateTelemetry = useCallback(() => {
    const state = stateRef.current;
    const route = routeRef.current;
    const remainingKm = route ? modeRef.current === 'drive' ? distance(state.position, route.end.coordinate) : Math.max(0, route.distanceKm - routeDistanceRef.current) : null;
    const arrived = !!route && (modeRef.current === 'drive' ? remainingKm! < .015 : routeDistanceRef.current >= route.distanceKm);
    const cursor = modeRef.current === 'drive' ? cursorRef.current : null;
    let navigationHint = '';
    if (route?.maneuvers.length) {
      const km = modeRef.current === 'playback' ? routeDistanceRef.current : cursor ? matchDrivingRoute(route, state.position, state.heading, routeDistanceRef.current) : null;
      if (km !== null) routeDistanceRef.current = km;
      navigationHint = routeGuidance(route, km);
      // Playback stops itself on arrival, which must not cut off that prompt.
      const finished = modeRef.current === 'playback' && arrived;
      updateVoice({ route, km, located: modeRef.current === 'playback' || !!cursor, arrived, speedMps: state.velocity, now: performance.now(), paused: (!activeRef.current && !finished) || suspendedRef.current || document.hidden });
    }
    const network = networkRef.current;
    if (cursor && cameraViewRef.current === 'cockpit' && followRef.current) {
      cockpitHeadingRef.current = cockpitLookAheadHeading(network, cursor, state);
    }
    const junction = cursor ? network.junction(cursor) : null;
    const road = cursor ? network.sample(cursor) : null;
    const decision = decisionRef.current;
    const freeSteering = freeDriveRef.current || routeFreeSteeringRef.current;
    const steering = freeSteering && state.velocity >= 0 ? heldSteering(keysRef.current) : null;
    const exits = junction ? network.junctionExits(junction, decision, steering, { freeSteering, showAlternatives: coach }) : [];
    const exitsKey = JSON.stringify(exits);
    if (exitsKey !== junctionExitsKeyRef.current) {
      junctionExitsKeyRef.current = exitsKey;
      setJunctionExits(exits);
    }
    const turns = exits.flatMap(exit => exit.turns);
    const canChooseExit = !!junction && !decision && junction.meters <= TURN_SELECTION_METERS;
    const openTurns = !freeSteering && canChooseExit ? turns : [];
    let junctionHint = blockedRef.current ?? '';
    if (decision) junctionHint = decision.turn ? `${TURN_CONTROLS[decision.turn]} selected · ${decision.turn} at junction` : 'Exit selected';
    else if (junction && turns.length) {
      const distance = junction.meters < 1 ? 'At junction' : `Junction in ${Math.ceil(junction.meters)} m`;
      junctionHint = `${distance} · ${turns.map(turn => `${freeSteering && turn === 'straight' ? 'W' : TURN_CONTROLS[turn]} ${turn}`).join(' / ')}`;
    } else if (junction && !junctionHint) junctionHint = 'Road ends ahead. Brake or reverse.';
    setTelemetry({ roadLevel: road?.roadLevel ?? null, junctionHint, navigationHint, openTurns, roadName: road?.name ?? '', roadsReady: !!cursor, speedKmh: state.velocity * 3.6, traveledKm: state.traveledKm, remainingKm, progress: route ? Math.min(100, routeDistanceRef.current / route.distanceKm * 100) : 0, arrived, position: state.position, heading: (state.heading + laneSteeringRef.current.yawDegrees + 360) % 360 });
    setCanChooseBranch(coach && canChooseExit && exits.some(exit => !exit.turns.length));
    return arrived;
  }, [coach, updateVoice]);

  const resizeVehicle = useCallback(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker || marker.getElement().style.display === 'none') return;
    const scale = mapboxgl.MercatorCoordinate.fromLngLat(stateRef.current.position).meterInMercatorCoordinateUnits();
    const useNavigationSize = followRef.current && !freeDriveRef.current;
    marker.getElement().style.setProperty('--vehicle-width', `${roadVehicleWidthPixels(map.getZoom(), scale, coach, useNavigationSize).toFixed(2)}px`);
  }, [coach]);

  const renderVehicle = useCallback((dt = 0, recenter = false) => {
    const vehicle = stateRef.current;
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    const inJourney = !!routeRef.current || freeDriveRef.current;
    const onRoad = inJourney && (modeRef.current === 'playback' || !!cursorRef.current);
    const cockpit = followRef.current && onRoad && cameraViewRef.current === 'cockpit';
    marker.getElement().style.display = onRoad && !cockpit ? '' : 'none';
    if (onRoad && !cockpit) marker.setLngLat(vehicle.position).setRotation(vehicle.heading + laneSteeringRef.current.yawDegrees);
    const cursor = cockpit && modeRef.current === 'drive' ? cursorRef.current : null;
    if (recenter && cursor) cockpitHeadingRef.current = cockpitLookAheadHeading(networkRef.current, cursor, vehicle);
    const heading = cursor ? cockpitHeadingRef.current : vehicle.heading;
    cameraHeadingRef.current = recenter ? heading : smoothBearing(cameraHeadingRef.current, heading, 1 - Math.exp(-Math.min(dt, .1) * 8));
    if (cockpit) {
      // A fixed eye height keeps the camera at the vehicle when it moves or turns.
      // Free-camera updates can emit zoomend synchronously as latitude changes.
      applyingCockpitRef.current = true;
      try {
        if (Math.abs(map.getVerticalFieldOfView() - COCKPIT_CAMERA.fieldOfView) > .01) map.setVerticalFieldOfView(COCKPIT_CAMERA.fieldOfView);
        const padding = cameraLayoutRef.current.cockpit;
        const current = map.getPadding();
        if (current.top !== padding.top || current.bottom !== padding.bottom || current.left !== padding.left || current.right !== padding.right) map.setPadding(padding);
        const camera = map.getFreeCameraOptions();
        camera.position = mapboxgl.MercatorCoordinate.fromLngLat(vehicle.position, COCKPIT_CAMERA.heightMeters);
        camera.setPitchBearing(COCKPIT_CAMERA.pitch, cameraHeadingRef.current + laneSteeringRef.current.yawDegrees);
        map.setFreeCameraOptions(camera);
      } finally {
        applyingCockpitRef.current = false;
      }
    } else if (Math.abs(map.getVerticalFieldOfView() - defaultFieldOfViewRef.current) > .01) {
      map.setVerticalFieldOfView(defaultFieldOfViewRef.current);
    }
    if (!cockpit && followRef.current && inJourney) {
      const camera = drivingCameraOptions({ position: vehicle.position, padding: cameraLayoutRef.current.map, bearing: cameraHeadingRef.current, recenter, zooming: map.isZooming(), now: performance.now(), zoomIntentUntil: zoomIntentUntilRef.current });
      if (camera) map.jumpTo(camera);
    } else if (!cockpit && followRef.current && recenter) {
      map.jumpTo({ ...ROAD_OVERVIEW_CAMERA, center: vehicle.position, bearing: vehicle.heading, padding: { left: 0, right: 0, top: 0, bottom: 0 } });
    }
    resizeVehicle();
  }, [resizeVehicle]);

  const initializeRoad = useCallback(() => {
    if (cursorRef.current || (!routeRef.current && !freeDriveRef.current) || modeRef.current !== 'drive') return false;
    const start = routeRef.current ? sampleDrivingRoute(routeRef.current, 0) : { position: startRef.current.position, bearing: startRef.current.heading };
    const cursor = networkRef.current.nearest(start.position, start.bearing, freeDriveRef.current ? 50 : 20);
    if (!cursor) return false;
    cursorRef.current = cursor;
    const sample = networkRef.current.sample(cursor);
    stateRef.current = { ...stateRef.current, position: sample.position, heading: sample.heading, velocity: 0 };
    return true;
  }, []);

  const readRoads = useCallback((map: MapboxMap) => {
    if (!map.isStyleLoaded()) return;
    const sources = new Set(map.getStyle().layers.filter(layer => 'source-layer' in layer && layer['source-layer'] === 'road').map(layer => 'source' in layer ? layer.source : '').filter((source): source is string => typeof source === 'string' && !!source));
    for (const source of sources) {
      networkRef.current.ingest(map.querySourceFeatures(source, { sourceLayer: 'road' }));
    }
    if (initializeRoad()) { renderVehicle(0, true); updateTelemetry(); }
  }, [initializeRoad, renderVehicle, updateTelemetry]);

  const attachMap = useCallback((map: MapboxMap) => {
    roadCleanupRef.current?.();
    mapRef.current = map;
    defaultFieldOfViewRef.current = map.getVerticalFieldOfView();
    const container = map.getContainer();
    const simulator = container.closest<HTMLElement>('[data-road-simulator]');
    const measureCamera = () => {
      const bounds = container.getBoundingClientRect();
      const mobile = bounds.width < 1024;
      const dock = mobile ? simulator?.querySelector('.touch-dpad')?.getBoundingClientRect() : null;
      const viewport = { width: bounds.width, height: bounds.height, controlsTop: dock?.height ? dock.top - bounds.top : bounds.height, controlsRight: mobile ? bounds.width : 0, plannerBottom: 0 };
      const cockpit = cockpitCameraPadding(viewport);
      cameraLayoutRef.current = { map: drivingCameraPadding(viewport), cockpit };
      simulator?.style.setProperty('--cockpit-bottom', `${cockpit.bottom}px`);
      renderVehicle();
    };
    const cameraObserver = new ResizeObserver(measureCamera);
    cameraObserver.observe(container);
    measureCameraRef.current = measureCamera;
    map.keyboard.disable(); // Mapbox keyboard movement must not compete with driving.
    markerRef.current?.remove();
    const element = document.createElement('div');
    element.className = coach ? 'vehicle vehicle-coach' : 'vehicle';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', coach ? 'Your motorway bus' : 'Your vehicle');
    element.innerHTML = coach ? roadCoachSvg() : `${roadCarSvg()}<span class="vehicle-rear" aria-hidden="true"></span>`;
    markerRef.current = new mapboxgl.Marker({ element, anchor: 'center', rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(stateRef.current.position).addTo(map);
    measureCamera();
    updateTelemetry();
    renderVehicle(0, true);
    setReady(true);
    readRoads(map);
    let roadTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshRoads = () => { if (roadTimer) return; roadTimer = setTimeout(() => { roadTimer = null; readRoads(map); }, 300); };
    map.on('idle', refreshRoads); map.on('sourcedata', refreshRoads);
    map.on('zoom', resizeVehicle);
    const onWheel = () => { zoomIntentUntilRef.current = performance.now() + 100; };
    const onZoomEnd = () => { if (!applyingCockpitRef.current) { zoomIntentUntilRef.current = 0; renderVehicle(); } };
    map.on('wheel', onWheel); map.on('zoomend', onZoomEnd);
    roadCleanupRef.current = () => { measureCameraRef.current = null; cameraObserver.disconnect(); if (roadTimer) clearTimeout(roadTimer); map.off('idle', refreshRoads); map.off('sourcedata', refreshRoads); map.off('zoom', resizeVehicle); map.off('wheel', onWheel); map.off('zoomend', onZoomEnd); };
  }, [coach, renderVehicle, readRoads, resizeVehicle, updateTelemetry]);

  useEffect(() => { measureCameraRef.current?.(); }, [active, mode, freeDriving]);

  const reset = useCallback(() => {
    clearInput();
    resetVoice();
    laneSteeringRef.current = CENTERED_LANE_STEERING;
    stateRef.current = { ...startRef.current, position: [...startRef.current.position] };
    decisionRef.current = null;
    routeDistanceRef.current = 0; cursorRef.current = null; blockedRef.current = null;
    initializeRoad();
    activeRef.current = (!!routeRef.current || freeDriveRef.current) && modeRef.current === 'drive';
    setActive(activeRef.current);
    updateTelemetry();
    renderVehicle(0, true);
  }, [clearInput, initializeRoad, renderVehicle, resetVoice, updateTelemetry]);

  const configureRoute = useCallback((route: DrivingRoute) => {
    freeDriveRef.current = false; setFreeDriving(false);
    routeRef.current = route;
    const start = sampleDrivingRoute(route, 0);
    startRef.current = { position: start.position, heading: start.bearing, velocity: 0, traveledKm: 0, routeKm: 0 };
    followRef.current = true; setFollowing(true);
    reset();
  }, [reset]);

  const relocate = useCallback((place: Place) => {
    freeDriveRef.current = false; setFreeDriving(false);
    routeRef.current = null;
    startRef.current = { position: [...place.coordinate], heading: 180, velocity: 0, traveledKm: 0, routeKm: 0 };
    modeRef.current = 'drive'; setModeState('drive');
    followRef.current = true; setFollowing(true);
    reset();
  }, [reset]);

  // Free drive shares the road graph and rAF physics; it never needs Directions
  // or a destination. New map tiles extend the graph as the camera follows.
  const startFreeDrive = useCallback((place: Place) => {
    routeRef.current = null;
    freeDriveRef.current = true; setFreeDriving(true);
    startRef.current = { position: [...place.coordinate], heading: mapRef.current?.getBearing() ?? 0, velocity: 0, traveledKm: 0, routeKm: 0 };
    modeRef.current = 'drive'; setModeState('drive');
    followRef.current = true; setFollowing(true);
    reset();
  }, [reset]);

  const continueFreeDrive = useCallback(() => {
    if (!routeRef.current) return null;
    const wasPlayback = modeRef.current === 'playback';
    routeRef.current = null;
    freeDriveRef.current = true; setFreeDriving(true);
    modeRef.current = 'drive'; setModeState('drive');
    startRef.current = { ...stateRef.current, velocity: 0, traveledKm: 0, routeKm: 0 };
    decisionRef.current = null;
    blockedRef.current = null;
    routeDistanceRef.current = 0;
    resetVoice();
    // Manual driving already has a connected cursor, with its backing history.
    // Playback needs to find a road at the current position before taking input.
    if (wasPlayback) clearInput();
    initializeRoad();
    updateTelemetry();
    renderVehicle();
    return startRef.current.position;
  }, [clearInput, initializeRoad, renderVehicle, resetVoice, updateTelemetry]);
  const setMode = useCallback((next: SimulationMode) => {
    if (!routeRef.current && !freeDriveRef.current) return;
    if (next === 'playback' && !routeRef.current) return;
    modeRef.current = next; setModeState(next);
    followRef.current = true; setFollowing(true);
    reset();
  }, [reset]);

  const toggle = useCallback(() => {
    if (!routeRef.current && !freeDriveRef.current) return;
    if (modeRef.current === 'playback' && updateTelemetry()) { reset(); activeRef.current = true; }
    else activeRef.current = !activeRef.current;
    setActive(activeRef.current);
    clearInput(); updateTelemetry();
  }, [clearInput, reset, updateTelemetry]);

  const suspend = useCallback((value: boolean) => { suspendedRef.current = value; if (value) { clearInput(); updateTelemetry(); } }, [clearInput, updateTelemetry]);
  const stop = useCallback(() => { activeRef.current = false; setActive(false); clearInput(); updateTelemetry(); }, [clearInput, updateTelemetry]);
  const explore = useCallback(() => {
    followRef.current = false;
    setFollowing(false);
    const map = mapRef.current;
    if (map && map.getPitch() !== DRIVING_CAMERA_PITCH) map.setPitch(DRIVING_CAMERA_PITCH);
    renderVehicle();
  }, [renderVehicle]);
  const focusPlace = useCallback((place: Place) => { explore(); mapRef.current?.easeTo({ center: place.coordinate, zoom: 16, pitch: 0, bearing: 0, duration: reducedRef.current ? 0 : 700 }); }, [explore]);
  const follow = useCallback(() => { followRef.current = true; setFollowing(true); mapRef.current?.stop(); renderVehicle(0, true); }, [renderVehicle]);
  const setCameraView = useCallback((view: RoadCameraView) => {
    if (coach && view === 'cockpit') return;
    cameraViewRef.current = view;
    setCameraViewState(view);
    follow();
  }, [coach, follow]);
  const overview = useCallback(() => {
    const route = routeRef.current;
    if (!route || !mapRef.current) return;
    explore();
    const bounds = new mapboxgl.LngLatBounds();
    for (const coordinate of route.feature.geometry.coordinates) bounds.extend(coordinate as [number, number]);
    mapRef.current.fitBounds(bounds, { padding: { top: 100, bottom: 300, left: 60, right: 60 }, pitch: 0, bearing: 0, duration: reducedRef.current ? 0 : 700, maxZoom: 17 });
  }, [explore]);
  const getSearchProximity = useCallback((): [number, number] => {
    const center = mapRef.current?.getCenter();
    return center ? [center.lng, center.lat] : startRef.current.position;
  }, []);
  const setSpeed = useCallback((value: PlaybackSpeed) => { speedRef.current = value; setSpeedState(value); }, []);
  const toggleFreeSteering = useCallback(() => {
    routeFreeSteeringRef.current = !routeFreeSteeringRef.current;
    setRouteFreeSteering(routeFreeSteeringRef.current);
    keysRef.current.delete('a');
    keysRef.current.delete('d');
    decisionRef.current = null;
    blockedRef.current = null;
    updateTelemetry();
  }, [updateTelemetry]);
  const chooseTurn = useCallback((turn: Turn | null) => {
    if (freeDriveRef.current || routeFreeSteeringRef.current || decisionRef.current || !cursorRef.current || suspendedRef.current || !activeRef.current || modeRef.current !== 'drive') return;
    const decision = networkRef.current.decide(cursorRef.current, turn ?? 'straight');
    if (!decision) return; // Invalid/unavailable directions never replace a valid choice.
    decisionRef.current = decision;
    blockedRef.current = null; updateTelemetry();
  }, [updateTelemetry]);
  const chooseExit = useCallback((edgeId: string) => {
    if (decisionRef.current || !cursorRef.current || suspendedRef.current || !activeRef.current || modeRef.current !== 'drive') return;
    const decision = networkRef.current.decideExit(cursorRef.current, edgeId);
    if (!decision) return;
    decisionRef.current = decision;
    blockedRef.current = null;
    updateTelemetry();
  }, [updateTelemetry]);
  const setKey = useCallback((key: DriveKey, pressed: boolean) => {
    if (pressed && (!!routeRef.current || freeDriveRef.current) && modeRef.current === 'drive' && activeRef.current && !suspendedRef.current) {
      if (!freeDriveRef.current && !routeFreeSteeringRef.current && (key === 'a' || key === 'd')) chooseTurn(key === 'a' ? 'left' : 'right');
      else keysRef.current.add(key);
    } else keysRef.current.delete(key);
  }, [chooseTurn]);

  useEffect(() => {
    const pressedKeys = keysRef.current;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const preference = () => { reducedRef.current = media.matches; };
    preference(); media.addEventListener('change', preference);
    const editable = (target: EventTarget | null) => target instanceof HTMLElement && (!!target.closest('input, textarea, select, [contenteditable="true"]'));
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || editable(event.target) || (!isDrivingKey(event.key) && event.key !== 'Enter') || modeRef.current !== 'drive' || !activeRef.current || suspendedRef.current || !mapRef.current || (!routeRef.current && !freeDriveRef.current)) return;
      if (event.key === 'Enter' && (freeDriveRef.current || routeFreeSteeringRef.current || (event.target instanceof HTMLElement && event.target.closest('button, a')))) return;
      event.preventDefault();
      if (event.key === 'Enter') { if (!event.repeat) chooseTurn('straight'); return; }
      const key = event.key.toLowerCase() as DriveKey;
      if (!event.repeat) setKey(key, true);
    };
    const keyup = (event: KeyboardEvent) => { if (isDrivingKey(event.key)) keysRef.current.delete(event.key.toLowerCase() as DriveKey); };
    const focus = (event: FocusEvent) => { if (editable(event.target)) { clearInput(); updateTelemetry(); } };
    const visibility = () => { clearInput(); updateTelemetry(); };
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', visibility);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('focusin', focus);
    const resize = () => renderVehicle();
    window.addEventListener('resize', resize);
    let frame = 0, lastUiUpdate = 0;
    const tick = (now: number) => {
      const previous = lastTimeRef.current; lastTimeRef.current = now;
      const dt = previous === null ? 0 : Math.min((now - previous) / 1000, .1);
      let steering: SteeringDirection | null = null;
      let headingChange = 0;
      if (mapRef.current && markerRef.current && activeRef.current && !suspendedRef.current && !document.hidden) {
        // One loop owns both manual physics and playback. Background/tab stalls
        // cannot accumulate time; only HUD updates cause React renders (~10Hz).
        const previousVehicle = stateRef.current;
        const previousLaneSteering = laneSteeringRef.current;
        if (modeRef.current === 'drive') {
          if (cursorRef.current) {
            steering = (freeDriveRef.current || routeFreeSteeringRef.current) ? heldSteering(keysRef.current) : null;
            const velocity = nextVelocity(stateRef.current.velocity, keysRef.current, dt);
            const signedKm = (stateRef.current.velocity + velocity) / 2 * dt / 1000;
            const result = networkRef.current.advance(cursorRef.current, signedKm, null, decisionRef.current, steering);
            if (result.decisionPassed) decisionRef.current = null;
            cursorRef.current = result.cursor; blockedRef.current = result.blocked;
            const sample = networkRef.current.sample(result.cursor);
            headingChange = (smoothBearing(previousVehicle.heading, sample.heading, 1) - previousVehicle.heading) * Math.sign(signedKm);
            let position = sample.position;
            if (freeDriveRef.current) {
              const pose = steerWithinRoad(previousLaneSteering, sample, steering, Math.sign(signedKm) * result.movedKm * 1000, dt);
              laneSteeringRef.current = pose;
              position = pose.position;
            }
            stateRef.current = { ...stateRef.current, position, heading: sample.heading, velocity: result.blocked ? 0 : velocity, traveledKm: stateRef.current.traveledKm + result.movedKm };
          } else stateRef.current = { ...stateRef.current, velocity: 0 };
        }
        else if (routeRef.current) {
          const route = routeRef.current;
          // Realistic 60km/h base speed, rather than compressing a cross-country
          // journey into minutes at street zoom. Multipliers affect playback only.
          routeDistanceRef.current = Math.min(route.distanceKm, routeDistanceRef.current + dt * 60 / 3600 * speedRef.current);
          const sample = sampleDrivingRoute(route, routeDistanceRef.current);
          stateRef.current = { position: sample.position, heading: smoothBearing(stateRef.current.heading, sample.bearing, 1 - Math.exp(-dt * 10)), velocity: 60 / 3.6 * speedRef.current, traveledKm: routeDistanceRef.current, routeKm: routeDistanceRef.current };
          headingChange = stateRef.current.heading - previousVehicle.heading;
        }
        // Avoid re-rendering WebGL while the car and camera are stationary.
        const moving = Math.abs(stateRef.current.velocity) > .001 || Math.abs(previousVehicle.velocity) > .001;
        const heading = followRef.current && cameraViewRef.current === 'cockpit' && cursorRef.current ? cockpitHeadingRef.current : stateRef.current.heading;
        const turningCamera = Math.abs(smoothBearing(cameraHeadingRef.current, heading, 1) - cameraHeadingRef.current) > .01;
        const laneYawChanged = Math.abs(laneSteeringRef.current.yawDegrees - previousLaneSteering.yawDegrees) > .01;
        if (moving || turningCamera || laneYawChanged) renderVehicle(dt);
        if (now - lastUiUpdate >= 100) {
          if (updateTelemetry() && modeRef.current === 'playback') { activeRef.current = false; setActive(false); clearInput(); updateTelemetry(); }
          lastUiUpdate = now;
        }
      }
      const wheel = steeringWheelRef.current;
      if (steering || headingChange || wheel.angle || wheel.roadTurn) {
        const next = nextSteeringWheel(wheel, steering, headingChange, dt);
        steeringWheelRef.current = next;
        if (next.angle !== wheel.angle) steeringWheelElementRef.current?.style.setProperty('--wheel-angle', `${next.angle.toFixed(1)}deg`);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', visibility); document.removeEventListener('visibilitychange', visibility); document.removeEventListener('focusin', focus);
      media.removeEventListener('change', preference);
      window.removeEventListener('resize', resize);
      roadCleanupRef.current?.(); roadCleanupRef.current = null;
      markerRef.current?.remove(); markerRef.current = null; mapRef.current = null;
      pressedKeys.clear();
    };
  }, [clearInput, chooseTurn, renderVehicle, setKey, updateTelemetry]);

  return { getSearchProximity, freeDriving, freeSteering: freeDriving || routeFreeSteering, startFreeDrive, continueFreeDrive, ready, mode, active, following, cameraView, speed, telemetry, junctionExits, canChooseBranch, attachMap, attachSteeringWheel, configureRoute, relocate, setMode, toggle, reset, suspend, stop, explore, focusPlace, follow, setCameraView, overview, setSpeed, setKey, chooseTurn, chooseExit, toggleFreeSteering };
}
















