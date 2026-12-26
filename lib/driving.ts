import { destination } from '@turf/turf';
import type { Coordinate } from './routeData';
export type DriveKey = 'w' | 'a' | 's' | 'd';
export type SteeringDirection = 'left' | 'right';
export interface VehicleState { position: Coordinate; heading: number; velocity: number; traveledKm: number }
export interface RoadVehicleState extends VehicleState { routeKm: number }

// Shared throttle physics. RoadNetwork owns spatial movement and junction choices.
// A normal city car: 0-60 km/h (16.7 m/s) takes about 6.7 seconds, the forward
// cap matches the road-mode 60 km/h limit, and braking is firmer than pull-away.
export const ROAD_SPEED_LIMIT_KMH = 60;
export const REVERSE_LIMIT_KMH = 25;
const ACCELERATION = 2.5; // m/s²
const BRAKING = 7; // m/s²
const COAST = 1.2; // m/s² of engine/rolling drag

export function nextVelocity(velocity: number, keys: ReadonlySet<DriveKey>, elapsed: number) {
  const dt = Math.max(0, Math.min(elapsed, .1));
  const throttle = Number(keys.has('w')) - Number(keys.has('s'));
  if (throttle) velocity += throttle * (velocity * throttle < 0 ? BRAKING : ACCELERATION) * dt;
  else velocity = Math.sign(velocity) * Math.max(0, Math.abs(velocity) - COAST * dt);
  return Math.max(-REVERSE_LIMIT_KMH / 3.6, Math.min(ROAD_SPEED_LIMIT_KMH / 3.6, velocity));
}
export function isDrivingKey(key: string): key is DriveKey { return ['w', 'a', 's', 'd'].includes(key.toLowerCase()); }

export function heldSteering(keys: ReadonlySet<DriveKey>): SteeringDirection | null {
  const direction = Number(keys.has('d')) - Number(keys.has('a'));
  return direction < 0 ? 'left' : direction > 0 ? 'right' : null;
}

export interface LaneSteeringState { offsetMeters: number; yawDegrees: number }
export const CENTERED_LANE_STEERING: LaneSteeringState = { offsetMeters: 0, yawDegrees: 0 };

/** Simulate lateral steering within the current road. Only the road cursor
 * can choose a connected edge, so the lateral position never selects a road. */
export function steerWithinRoad(
  previous: LaneSteeringState,
  road: { position: Coordinate; heading: number; lateralOffsetLimit: number },
  direction: SteeringDirection | null,
  traveledMeters: number,
  dt: number,
) {
  const clampToRoad = (offset: number) => Math.max(-road.lateralOffsetLimit, Math.min(road.lateralOffsetLimit, offset));
  const side = direction === 'right' ? 1 : direction === 'left' ? -1 : 0;
  const lateralStep = Math.min(Math.abs(traveledMeters) * .16, dt * 1.6) * Math.sign(traveledMeters) * side;
  const initialOffset = clampToRoad(previous.offsetMeters);
  const offsetMeters = clampToRoad(initialOffset + lateralStep);
  const yaw = traveledMeters ? Math.atan((offsetMeters - initialOffset) / traveledMeters) * (180 / Math.PI) : 0;
  const yawDegrees = previous.yawDegrees + (yaw - previous.yawDegrees) * (1 - Math.exp(-dt * 10));
  const position = offsetMeters
    ? destination(road.position, offsetMeters / 1000, road.heading + 90).geometry.coordinates as Coordinate
    : road.position;
  return { offsetMeters, yawDegrees, position };
}

export interface SteeringWheelState { angle: number; roadTurn: number }
const MAX_WHEEL_ANGLE = 110;

/** Direct input moves the wheel immediately. A driven bend also moves it, with
 *  a short decay so a heading change at a map vertex is visible across frames. */
export function nextSteeringWheel(previous: SteeringWheelState, steering: SteeringDirection | null, headingChange: number, dt: number): SteeringWheelState {
  const roadTurn = Math.max(-MAX_WHEEL_ANGLE, Math.min(MAX_WHEEL_ANGLE, previous.roadTurn * Math.exp(-dt * 5) + headingChange * 2.5));
  const target = steering === 'left' ? -MAX_WHEEL_ANGLE : steering === 'right' ? MAX_WHEEL_ANGLE : roadTurn;
  const angle = previous.angle + (target - previous.angle) * (1 - Math.exp(-dt * 17));
  return { angle: Math.abs(angle) < .05 && Math.abs(target) < .05 ? 0 : angle, roadTurn: Math.abs(roadTurn) < .05 ? 0 : roadTurn };
}
