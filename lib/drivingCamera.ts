import { bearing } from '@turf/turf';
import type { RoadVehicleState } from './driving';
import type { RoadCursor, RoadNetwork } from './roadNetwork';
import { smoothBearing } from './simulation';

export const DRIVING_CAMERA_PITCH = 0;
export const ROAD_OVERVIEW_CAMERA = { zoom: 16.5, pitch: DRIVING_CAMERA_PITCH };
export const DRIVING_CAMERA_ZOOM = 17.5;
export const COCKPIT_CAMERA = { heightMeters: 1.55, pitch: 82, fieldOfView: 57 };
export type RoadCameraView = 'cockpit' | 'map';

export function drivingCameraOptions(input: {
  position: [number, number]; bearing: number; padding: ReturnType<typeof drivingCameraPadding>;
  recenter: boolean; zooming: boolean; now: number; zoomIntentUntil: number;
}) {
  if (!input.recenter && (input.zooming || input.now < input.zoomIntentUntil)) return null;
  return { center: input.position, bearing: input.bearing, pitch: DRIVING_CAMERA_PITCH, padding: input.padding, ...(input.recenter ? { zoom: DRIVING_CAMERA_ZOOM } : {}) };
}

export interface CameraViewport {
  width: number;
  height: number;
  controlsTop: number;
  controlsRight: number;
  plannerBottom: number;
}

/** Leave room for the controls and the upper-right mini-map. */
export function cockpitCameraPadding(view: CameraViewport) {
  const { bottom, left, right } = drivingCameraPadding(view);
  const fullWidthControls = view.controlsRight > view.width * .65;
  const top = fullWidthControls ? Math.min(82, bottom * .35, Math.max(0, view.height - bottom - 80)) : 0;
  const miniMapSpace = fullWidthControls ? Math.min(90, Math.max(0, view.width - left - right) * .25) : 0;
  return { top, bottom, left, right: right + miniMapSpace };
}

/** Look into connected bends without turning the vehicle or previewing unchosen exits. */
export function cockpitLookAheadHeading(network: RoadNetwork, cursor: RoadCursor, vehicle: RoadVehicleState) {
  if (vehicle.velocity < 0) return vehicle.heading;
  const preview = network.advance(cursor, .026, null);
  if (preview.movedKm < .003) return vehicle.heading;
  const ahead = network.sample(preview.cursor).position;
  // Measure the bend from the road cursor, so an offset vehicle does not
  // turn its camera toward the centre of a straight road.
  return smoothBearing(vehicle.heading, bearing(network.sample(cursor).position, ahead), .75);
}

/** Keep the car below the centre of the unobstructed map, leaving road ahead. */
export function drivingCameraPadding(view: CameraViewport) {
  const width = Math.max(1, view.width);
  const height = Math.max(1, view.height);
  const fullWidthControls = view.controlsRight > width * .65;
  const minVisibleHeight = Math.min(96, height * .45);
  const bottom = fullWidthControls
    ? Math.min(Math.max(0, height - view.controlsTop + 18), height - minVisibleHeight)
    : Math.min(40, height * .1);
  const safeTop = fullWidthControls
    ? Math.min(Math.max(20, view.plannerBottom + 20), height - bottom - minVisibleHeight)
    : Math.min(80, height * .15);
  const visibleHeight = height - bottom - safeTop;
  const top = safeTop + visibleHeight * .44;
  const left = fullWidthControls ? Math.min(16, width * .05) : Math.min(view.controlsRight + 40, width * .55);
  const right = Math.min(fullWidthControls ? 16 : 48, width * .1);
  return { top, bottom, left, right };
}
