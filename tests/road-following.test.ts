import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destination, distance } from '@turf/turf';
import { RoadNetwork } from '../lib/roadNetwork';
import { CENTERED_LANE_STEERING, steerWithinRoad } from '../lib/driving';
import type { Coordinate } from '../lib/routeData';
import type { Feature, LineString } from 'geojson';

const road = (coordinates: Coordinate[], properties: Record<string, unknown> = {}): Feature<LineString> => ({ type: 'Feature', properties: { class: 'street', ...properties }, geometry: { type: 'LineString', coordinates } });
const at = (origin: Coordinate, bearing: number, meters: number): Coordinate => destination(origin, meters / 1000, bearing).geometry.coordinates as Coordinate;
const start: Coordinate = [74, 31], junction: Coordinate = [74, 31.001];

test('driving straight past a shallow U-turn opening keeps the main road', () => {
  const graph = new RoadNetwork();
  // The main road continues through a short skewed stub; the U-turn lane leaves
  // at a shallow angle before curving back across the median.
  const stub = at(junction, 40, 9), north = at(stub, 0, 120);
  const u1 = at(junction, -20, 10), u2 = at(u1, -80, 10), u3 = at(u2, -170, 25);
  graph.ingest([road([start, junction]), road([junction, stub, north]), road([junction, u1, u2, u3])]);

  const cursor = graph.nearest(start, 0)!;
  const opening = graph.junction(cursor)!;
  const straights = opening.choices.filter(choice => choice.turn === 'straight');
  assert.equal(straights.length, 1, 'only the connected through road is a straight exit');
  const uTurn = opening.choices.find(choice => choice.turn === 'left')!;
  assert.ok(uTurn, 'the U-turn departure is a turn, not a straight continuation');
  assert.ok(uTurn.exitAngle < -60, 'the exit is judged by where it actually leads');

  const driven = graph.advance(cursor, distance(start, junction) + .012, null);
  assert.equal(driven.blocked, null);
  const point = graph.sample(driven.cursor).position;
  assert.ok(point[1] > junction[1], 'the car crossed the opening');
  assert.ok(point[0] > junction[0], 'the car stayed on the main road, not the U-turn lane');
});

test('an intentional U-turn selects the connector through driver input', () => {
  const graph = new RoadNetwork();
  const u1 = at(junction, -20, 10), u2 = at(u1, -80, 10), u3 = at(u2, -170, 25);
  const stub = at(junction, 40, 9), north = at(stub, 0, 120);
  graph.ingest([road([start, junction]), road([junction, stub, north]), road([junction, u1, u2, u3])]);

  const cursor = graph.nearest(start, 0)!;
  const near = graph.advance(cursor, distance(start, junction) - .04, null).cursor;
  const decision = graph.decide(near, 'left');
  assert.ok(decision, 'A commits the connected U-turn lane');
  const guides = graph.junctionExits(graph.junction(near)!, null);
  const leftGuide = guides.find(guide => guide.turns.includes('left'))!;
  assert.deepEqual(leftGuide.path.slice(0, 3), [junction, u1, u2]);
  assert.deepEqual(graph.junctionExits(graph.junction(near)!, decision), [{ ...leftGuide, selected: true }]);
  const turned = graph.advance(near, .05, null, decision);
  assert.equal(turned.blocked, null);
  assert.equal(turned.decisionPassed, true);
  assert.ok(graph.sample(turned.cursor).position[0] < junction[0], 'the car entered the U-turn lane');
});

test('a near-aligned side road curving away does not beat the named through road', () => {
  const graph = new RoadNetwork();
  const mainBend = at(junction, 16, 10), mainAhead = at(mainBend, 0, 150);
  const sideBend = at(junction, -4, 15), sideAway = at(sideBend, 80, 40);
  graph.ingest([
    road([start, junction], { name: 'Main Road' }),
    road([junction, mainBend, mainAhead], { name: 'Main Road' }),
    road([junction, sideBend, sideAway], { name: 'Side Road' }),
  ]);

  const cursor = graph.nearest(start, 0)!;
  const view = graph.junction(cursor)!;
  assert.equal(view.choices.find(choice => choice.edge.name === 'Main Road')!.turn, 'straight');
  assert.equal(view.choices.find(choice => choice.edge.name === 'Side Road')!.turn, 'right');
  const driven = graph.advance(cursor, distance(start, junction) + .02, null);
  assert.equal(driven.blocked, null);
  assert.equal(graph.sample(driven.cursor).name, 'Main Road');
});

test('a named through road wins a near-collinear four-way junction', () => {
  const graph = new RoadNetwork();
  const through = at(junction, 10, 160);
  const crossA = at(junction, -6, 160), crossB = at(junction, 174, 160);
  graph.ingest([
    road([start, junction], { name: 'Ferozepur Road' }),
    road([junction, through], { name: 'Ferozepur Road' }),
    road([crossB, junction, crossA], { name: 'Canal Road' }),
  ]);
  const driven = graph.advance(graph.nearest(start, 0)!, distance(start, junction) + .02, null);
  assert.equal(driven.blocked, null);
  assert.equal(graph.sample(driven.cursor).name, 'Ferozepur Road');
});

test('a missing continuation never auto-follows a U-turn exit and driving recovers when tiles load', () => {
  const graph = new RoadNetwork();
  const u1 = at(junction, -20, 10), u2 = at(u1, -80, 10);
  graph.ingest([road([start, junction]), road([junction, u1, u2])]);
  const cursor = graph.nearest(start, 0)!;
  const stopped = graph.advance(cursor, distance(start, junction) + .02, null);
  assert.match(stopped.blocked!, /No road ahead/);
  assert.deepEqual(graph.sample(stopped.cursor).position, junction);

  // New tiles deliver the continuation at the same node: holding W moves on.
  const stub = at(junction, 12, 8), north = at(stub, 0, 120);
  graph.ingest([road([junction, stub, north])]);
  const resumed = graph.advance(stopped.cursor, .02, null);
  assert.equal(resumed.blocked, null);
  const point = graph.sample(resumed.cursor).position;
  assert.ok(point[0] > junction[0] && point[1] > junction[1]);
});

test('a skewed first segment on a named through road continues without input', () => {
  const graph = new RoadNetwork();
  const stub = at(junction, 52, 12), ahead = at(stub, 0, 140);
  graph.ingest([road([start, junction], { name: 'Canal Road' }), road([junction, stub, ahead], { name: 'Canal Road' })]);
  const driven = graph.advance(graph.nearest(start, 0)!, distance(start, junction) + .02, null);
  assert.equal(driven.blocked, null);
  assert.equal(graph.sample(driven.cursor).name, 'Canal Road');
  assert.ok(graph.sample(driven.cursor).position[1] > junction[1]);
});

test('driver A/D selects a shallow service-road branch while W keeps the main road', () => {
  const graph = new RoadNetwork();
  const mainAhead = at(junction, 4, 140), serviceAhead = at(junction, -4, 140);
  graph.ingest([
    road([start, junction], { name: 'Main Boulevard' }),
    road([junction, mainAhead], { name: 'Main Boulevard' }),
    road([junction, serviceAhead], { name: 'Service Road' }),
  ]);
  const cursor = graph.nearest(start, 0)!;
  const view = graph.junction(cursor)!;
  assert.equal(view.choices.length, 2);
  assert.ok(view.choices.every(choice => choice.turn === 'straight'), 'a shallow fork is straight for both branches');
  const guides = graph.junctionExits(view, null);
  assert.deepEqual(guides.map(guide => guide.turns), [['left'], ['straight', 'right']]);
  assert.ok(guides[0].path[1][0] < junction[0]);
  const held = graph.advance(cursor, distance(start, junction) + .02, null);
  assert.equal(graph.sample(held.cursor).name, 'Main Boulevard');

  const near = graph.advance(cursor, distance(start, junction) - .04, null).cursor;
  const decision = graph.decide(near, 'left');
  assert.ok(decision, 'A picks the left-leaning branch of a shallow fork');
  const turned = graph.advance(near, .05, null, decision);
  assert.equal(turned.blocked, null);
  assert.equal(graph.sample(turned.cursor).name, 'Service Road');
  const steered = graph.advance(near, .05, null, null, 'left');
  assert.equal(steered.blocked, null);
  assert.equal(graph.sample(steered.cursor).name, 'Service Road');
});

test('nearest snapping prefers the road matching the vehicle heading over a closer opposite carriageway', () => {
  const graph = new RoadNetwork();
  const northboundStart: Coordinate = [74, 31], southboundStart = at(northboundStart, 90, 16);
  const northboundEnd = at(northboundStart, 0, 250), southboundEnd = at(southboundStart, 180, 250);
  graph.ingest([
    road([northboundStart, northboundEnd], { oneway: 'true' }),
    road([southboundStart, southboundEnd], { oneway: 'true' }),
  ]);
  const position = at(southboundStart, 45, 1);
  const north = graph.nearest(position, 0)!;
  assert.ok(Math.abs(graph.sample(north).position[0] - northboundStart[0]) < 1e-5, 'northbound heading snaps to the northbound carriageway');
  assert.ok(Math.abs(graph.sample(north).heading) < 1);
  const south = graph.nearest(position, 180)!;
  assert.ok(Math.abs(graph.sample(south).heading - 180) < 1, 'southbound heading snaps to the southbound carriageway');
});

test('a shallow motorway ramp remains selectable when straight and side streets use the keys', () => {
  const graph = new RoadNetwork();
  graph.ingest([
    road([start, junction, at(junction, 4, 140)], { name: 'Main road', oneway: 'true' }),
    road([junction, at(junction, -8, 140)], { class: 'motorway_link', name: 'Motorway ramp', oneway: 'true' }),
    road([junction, at(junction, -75, 140)], { name: 'Side street', oneway: 'true' }),
    road([at(junction, 45, 140), junction], { class: 'motorway_link', name: 'Incoming ramp', oneway: 'true' }),
  ]);
  const startCursor = graph.nearest(start, 0)!;
  const view = graph.junction(startCursor)!;
  const exits = graph.junctionExits(view, null, 'right', { freeSteering: true, showAlternatives: true });
  assert.deepEqual(exits.map(exit => [exit.roadName, exit.turns]), [
    ['Side street', ['left']], ['Main road', ['straight']], ['Motorway ramp', []],
  ]);
  assert.ok(exits.every(exit => !exit.selected), 'D does not select the forward edge');
  const ramp = exits.find(exit => exit.roadName === 'Motorway ramp')!;
  assert.equal(graph.decideExit(startCursor, ramp.edgeId), null, 'exit selection waits for the junction window');
  const near = graph.advance(startCursor, distance(start, junction) - .04, null).cursor;
  const continued = graph.advance(near, .06, null, null, 'right');
  assert.equal(graph.sample(continued.cursor).name, 'Main road');
  assert.equal(graph.decideExit(near, 'unconnected'), null);
  const decision = graph.decideExit(near, ramp.edgeId)!;
  const turned = graph.advance(near, .06, null, decision);
  assert.equal(turned.blocked, null);
  assert.equal(graph.sample(turned.cursor).name, 'Motorway ramp');
});

test('holding Free drive steering changes lanes before a junction and releasing it holds the position', () => {
  const graph = new RoadNetwork();
  graph.ingest([road([start, at(start, 0, 350)], { class: 'motorway', oneway: 'true' })]);
  let cursor = graph.nearest(start, 0)!;
  let steering = CENTERED_LANE_STEERING;
  for (let step = 0; step < 30; step++) {
    const result = graph.advance(cursor, .0015, null, null, 'right');
    cursor = result.cursor;
    steering = steerWithinRoad(steering, graph.sample(cursor), 'right', result.movedKm * 1000, .1);
  }
  const center = graph.sample(cursor);
  assert.equal(graph.junction(cursor), null);
  assert.equal(steering.offsetMeters, center.lateralOffsetLimit);
  const heldLane = steerWithinRoad(steering, center, null, 1.5, .1);
  assert.ok(heldLane.position[0] > center.position[0]);
  assert.ok(Math.abs(distance(center.position, heldLane.position) * 1000 - 3.2) < .001);
  assert.equal(heldLane.offsetMeters, steering.offsetMeters);
  assert.equal(steerWithinRoad(heldLane, center, 'left', 0, .1).offsetMeters, heldLane.offsetMeters);
  assert.ok(steerWithinRoad(heldLane, center, 'left', 1.5, .1).offsetMeters < heldLane.offsetMeters);
});

test('lane positioning stays on the road graph and tightens to the connected ramp', () => {
  const graph = new RoadNetwork();
  graph.ingest([
    road([start, at(junction, 0, 160)], { class: 'motorway', name: 'Motorway', oneway: 'true' }),
    road([junction, at(junction, 40, 100)], { class: 'motorway_link', name: 'Exit ramp', oneway: 'true' }),
  ]);
  const cursor = graph.nearest(start, 0)!;
  const near = graph.advance(cursor, distance(start, junction) - .005, null).cursor;
  const linedUp = steerWithinRoad({ offsetMeters: 3.2, yawDegrees: 0 }, graph.sample(near), 'right', 1.5, .1);
  assert.equal(linedUp.offsetMeters, 3.2, 'splitting the motorway at the ramp preserves its width');
  const straight = graph.advance(near, .02, null);
  assert.equal(graph.sample(straight.cursor).name, 'Motorway', 'lane position alone does not select an exit');
  const exited = graph.advance(near, .02, null, null, 'right');
  const ramp = graph.sample(exited.cursor);
  assert.equal(ramp.name, 'Exit ramp');
  const onRamp = steerWithinRoad(linedUp, ramp, 'right', 1.5, .1);
  assert.ok(distance(ramp.position, onRamp.position) * 1000 <= .551, 'the narrower ramp limits the offset');
});
