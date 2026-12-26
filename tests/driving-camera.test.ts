import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cockpitCameraPadding, cockpitLookAheadHeading, drivingCameraPadding, drivingCameraOptions, DRIVING_CAMERA_ZOOM, ROAD_OVERVIEW_CAMERA } from '../lib/drivingCamera';
import { roadVehicleWidthPixels } from '../lib/roadVehicle';
import { RoadNetwork } from '../lib/roadNetwork';
import { nextVelocity } from '../lib/driving';
import { bearing } from '@turf/turf';
import type { Coordinate } from '../lib/routeData';

test('W moves toward the car nose for north, south, east and west driving', () => {
  for (const end of [[74, 31.001], [74, 30.999], [74.001, 31], [73.999, 31]]) {
    const graph = new RoadNetwork();
    graph.ingest([{ type: 'Feature', properties: { class: 'street', oneway: 'true' }, geometry: { type: 'LineString', coordinates: [[74, 31], end] } }]);
    const heading = bearing([74, 31], end);
    const cursor = graph.nearest([74, 31], heading)!;
    const before = graph.sample(cursor);
    const velocity = nextVelocity(0, new Set(['w']), .1);
    const after = graph.sample(graph.advance(cursor, velocity * .1 / 1000, null).cursor);
    const movementHeading = bearing(before.position, after.position);
    assert.ok(Math.abs(((movementHeading - before.heading + 540) % 360) - 180) < .01);
  }
});

test('the car and coach stay legible in the flat map without crowding the overview', () => {
  const unitsPerMeterAtLahore = 2.92e-8;
  for (const coach of [false, true]) {
    const followWidth = roadVehicleWidthPixels(DRIVING_CAMERA_ZOOM, unitsPerMeterAtLahore, coach, true);
    assert.ok(followWidth >= 10 && followWidth <= 16);
    const closerWidth = roadVehicleWidthPixels(19, unitsPerMeterAtLahore, coach, true);
    assert.ok(closerWidth > followWidth);
    assert.equal(roadVehicleWidthPixels(3, unitsPerMeterAtLahore, coach), 5);
    assert.equal(roadVehicleWidthPixels(23, unitsPerMeterAtLahore, coach, true), 28);
  }
});

test('following yields to zoom gestures, then resumes without resetting the chosen zoom', () => {
  const input = { position: [74, 31] as [number, number], bearing: 180, padding: { top: 80, bottom: 40, left: 440, right: 48 }, recenter: false, zooming: false, now: 1000, zoomIntentUntil: 1100 };
  assert.equal(drivingCameraOptions(input), null);
  assert.equal(drivingCameraOptions({ ...input, now: 1200, zooming: true }), null);
  const resumed = drivingCameraOptions({ ...input, now: 1200 })!;
  assert.equal('zoom' in resumed, false);
  assert.equal(resumed.bearing, 180);
  assert.equal(resumed.pitch, 0);
  assert.deepEqual(resumed.center, input.position);
  const recentered = drivingCameraOptions({ ...input, recenter: true })!;
  assert.equal(recentered.zoom, DRIVING_CAMERA_ZOOM);
  assert.equal(recentered.pitch, 0);
  assert.equal(ROAD_OVERVIEW_CAMERA.pitch, 0);
});

test('desktop follow leaves the car to the right of controls with more road ahead', () => {
  const view = { width: 1280, height: 800, controlsTop: 360, controlsRight: 408, plannerBottom: 100 };
  const padding = drivingCameraPadding(view);
  const carX = (padding.left + view.width - padding.right) / 2;
  const carY = (padding.top + view.height - padding.bottom) / 2;
  assert.ok(carX > view.controlsRight + 40);
  assert.ok(carY > view.height * .65);
  assert.ok(view.height - padding.bottom - carY > 100);
});

test('the cockpit frames the windshield between the phone controls and mini-map', () => {
  const view = { width: 390, height: 844, controlsTop: 615, controlsRight: 382, plannerBottom: 75 };
  const cockpit = cockpitCameraPadding(view);
  const navigation = drivingCameraPadding(view);
  assert.ok(cockpit.top > 0 && cockpit.top < navigation.top);
  assert.equal(cockpit.bottom, navigation.bottom);
  assert.ok(cockpit.left < cockpit.right);
});

test('the cockpit looks into a connected bend while leaving the actual heading and cursor intact', () => {
  const graph = new RoadNetwork();
  const start: Coordinate = [74, 31];
  const bend: Coordinate = [74.00003, 31.00006];
  const end: Coordinate = [74.00002, 31.0004];
  graph.ingest([{ type: 'Feature', properties: { class: 'street', oneway: 'true' }, geometry: { type: 'LineString', coordinates: [start, bend, end] } }]);
  const cursor = graph.nearest(start, bearing(start, bend))!;
  const pose = { ...graph.sample(cursor), velocity: 5, traveledKm: 0, routeKm: 0 };
  const look = cockpitLookAheadHeading(graph, cursor, pose);
  assert.ok(look > 0 && look < pose.heading);
  assert.equal(cockpitLookAheadHeading(graph, cursor, { ...pose, position: [74.000035, 31] }), look);
  assert.equal(cockpitLookAheadHeading(graph, cursor, { ...pose, velocity: -1 }), pose.heading);
  assert.deepEqual(graph.sample(cursor).position, start);
  assert.equal(cursor.history.length, 0);
});

test('phone and tablet follow leave room above compact and expanded controls', () => {
  for (const [width, controlsTop] of [[390, 480], [390, 400], [390, 340], [820, 510]]) {
    const view = { width, height: 844, controlsTop, controlsRight: width - 8, plannerBottom: 90 };
    const padding = drivingCameraPadding(view);
    const carY = (padding.top + view.height - padding.bottom) / 2;
    assert.ok(carY + 31 < controlsTop);
    assert.ok(carY - 62 > view.plannerBottom);
    assert.equal((padding.left + view.width - padding.right) / 2, view.width / 2);
  }
});

test('short, landscape and loading viewports always retain valid camera padding', () => {
  for (const [width, height] of [[390, 540], [844, 390], [640, 540], [0, 0]]) {
    const padding = drivingCameraPadding({ width, height, controlsTop: 50, controlsRight: 408, plannerBottom: 400 });
    assert.ok(padding.left + padding.right < Math.max(1, width));
    assert.ok(padding.top + padding.bottom < Math.max(1, height));
    assert.ok(Object.values(padding).every(value => Number.isFinite(value) && value >= 0));
  }
});
