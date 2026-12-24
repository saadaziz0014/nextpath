import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { distance } from '@turf/turf';
import { NavigationAudio } from '../lib/audio/navigation';
import { maneuverPrompt, VoiceNavigator, VOICE_CLIPS, type ManeuverPrompt, type VoiceClip } from '../lib/navigationVoice';
import { createDrivingRoute, DEFAULT_END, DEFAULT_START, fetchDrivingRoute, type DrivingRoute } from '../lib/routes';
import { audioHarness } from './helpers/audioHarness';

const SECONDS: Record<string, number> = { 'in-500-metres': 1.65, 'in-100-metres': 1.61, 'in-50-metres': 1.3, 'turn-left': .87, 'turn-right': .83, 'keep-left': .92, 'keep-right': .89, 'continue-straight': 1.29, 'u-turn': 1.14, roundabout: 2.37, arrived: 1.11, 'off-route': 1.02 };

function plan(kilometres: number, steps: [number, ManeuverPrompt | null][]): DrivingRoute {
  const route = createDrivingRoute([[74, 31], [74, 31 + kilometres / 111.195]], DEFAULT_START, DEFAULT_END);
  route.maneuvers = [...steps.map(([km, prompt]) => ({ km, prompt, instruction: 'step' })), { km: route.distanceKm, prompt: null, instruction: 'Arrive' }];
  return route;
}

/** Drive a route at a fixed speed with the app's 10 Hz updates and real clip lengths. */
function drive(route: DrivingRoute, kmh: number, navigator = new VoiceNavigator(), from = 0) {
  const said: { metres: number; phrase: string }[] = [];
  let busyUntil = 0;
  for (let now = 0, km = from; now < 600_000; now += 100, km = Math.min(route.distanceKm, km + kmh / 36000)) {
    const arrived = km >= route.distanceKm;
    const phrase = navigator.next({ route, km, located: true, arrived, speedMps: kmh / 3.6, now, busy: now < busyUntil });
    if (phrase) {
      said.push({ metres: km * 1000, phrase: phrase.join(' ') });
      busyUntil = now + phrase.reduce((sum, clip) => sum + SECONDS[clip], 0) * 1000;
    }
    if (arrived && now > busyUntil + 1000) break;
  }
  return said;
}
const phrases = (said: { phrase: string }[]) => said.map(entry => entry.phrase);

test('Mapbox maneuvers select the matching recorded instruction', () => {
  const cases: [string, string | undefined, ManeuverPrompt | null][] = [
    ['turn', 'left', 'turn-left'], ['turn', 'sharp right', 'turn-right'], ['turn', 'slight left', 'keep-left'],
    ['end of road', 'right', 'turn-right'], ['continue', 'uturn', 'u-turn'], ['turn', 'straight', 'continue-straight'],
    ['fork', 'left', 'keep-left'], ['off ramp', 'right', 'keep-right'], ['on ramp', 'left', 'turn-left'], ['merge', 'slight right', 'keep-right'],
    ['new name', 'slight left', 'continue-straight'], ['new name', 'right', 'turn-right'],
    ['roundabout', 'right', 'roundabout'], ['rotary', undefined, 'roundabout'], ['exit roundabout', 'right', null],
    ['arrive', 'left', null], ['depart', 'left', null], ['turn', undefined, null],
  ];
  for (const [type, modifier, expected] of cases) assert.equal(maneuverPrompt(type, modifier), expected, `${type} ${modifier}`);
});

test('fetched directions carry their spoken prompt beside the written instruction', async t => {
  const coordinates = [[74, 31], [74, 31.006], [74.01, 31.006]] as [number, number][];
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates }, duration: 1, legs: [{ steps: [
    { distance: distance(coordinates[0], coordinates[1]) * 1000, maneuver: { type: 'depart', instruction: 'Head north' } },
    { distance: distance(coordinates[1], coordinates[2]) * 1000, maneuver: { type: 'turn', modifier: 'right', instruction: 'Turn right' } },
    { distance: 0, maneuver: { type: 'arrive', instruction: 'Arrive' } },
  ] }] }] })));
  const route = await fetchDrivingRoute(DEFAULT_START, DEFAULT_END, 'pk.test', new AbortController().signal);
  assert.deepEqual(route.maneuvers.map(maneuver => maneuver.prompt), ['turn-right', null]);
});

test('a turn is announced once at each recorded distance, then arrival', () => {
  const said = drive(plan(1.2, [[.8, 'turn-right']]), 60);
  assert.deepEqual(phrases(said), ['in-500-metres turn-right', 'in-100-metres turn-right', 'in-50-metres turn-right', 'arrived']);
  [500, 100, 50].forEach((metres, index) => assert.ok(Math.abs(800 - said[index].metres - metres) < 4));
});

test('a short approach never states a distance that is already wrong', () => {
  assert.deepEqual(phrases(drive(plan(.6, [[.3, 'turn-left']]), 60)), ['in-100-metres turn-left', 'in-50-metres turn-left', 'arrived']);
  // The second turn is only 30 metres after the first.
  assert.deepEqual(phrases(drive(plan(.6, [[.3, 'turn-left'], [.33, 'turn-right']]), 60)).slice(0, 3), ['in-100-metres turn-left', 'in-50-metres turn-left', 'turn-right']);
});

test('continuing straight is mentioned once and unspoken steps are skipped over', () => {
  assert.deepEqual(phrases(drive(plan(1.2, [[.8, 'continue-straight']]), 60)), ['in-100-metres continue-straight', 'arrived']);
  assert.deepEqual(phrases(drive(plan(1.2, [[.7, null], [.8, 'keep-left']]), 60)), ['in-500-metres keep-left', 'in-100-metres keep-left', 'in-50-metres keep-left', 'arrived']);
});

test('fast playback drops distances it has no time to say', () => {
  for (const multiplier of [2, 5, 10]) {
    const route = plan(3, [[1.5, 'turn-left']]);
    const said = drive(route, 60 * multiplier);
    assert.equal(said[0].phrase, 'in-500-metres turn-left');
    assert.equal(said.at(-1)!.phrase, 'arrived');
    for (const entry of said.slice(0, -1)) assert.ok(entry.metres <= 1500, `${multiplier}x spoke after the turn`);
    if (multiplier >= 5) assert.deepEqual(phrases(said), ['in-500-metres turn-left', 'turn-left', 'arrived']);
  }
});

test('off route is spoken once after a sustained departure and guidance resumes on return', () => {
  const route = plan(1.2, [[.8, 'turn-right']]), navigator = new VoiceNavigator();
  const at = (now: number, km: number | null, extra = {}) => navigator.next({ route, km, located: true, arrived: false, speedMps: 10, now, busy: false, ...extra });
  assert.deepEqual(at(0, .705), ['in-100-metres', 'turn-right']);
  assert.equal(at(100, null), null); assert.equal(at(1500, null), null);
  assert.equal(at(1600, .72), null); // a brief matching gap says nothing
  assert.equal(at(1700, null), null); assert.equal(at(3000, null), null);
  assert.equal(at(3800, null, { speedMps: 0 }), null);
  assert.deepEqual(at(3900, null), ['off-route']);
  assert.equal(at(9000, null), null);
  assert.deepEqual(at(9100, .705), ['in-100-metres', 'turn-right']);
  assert.equal(at(20000, null, { located: false }), null);
});

test('position jitter at a corner does not repeat the turn, and reset starts over', () => {
  const route = plan(1.2, [[.3, 'turn-left'], [.9, 'turn-right']]), navigator = new VoiceNavigator();
  const at = (km: number, arrived = false) => navigator.next({ route, km, located: true, arrived, speedMps: 5, now: 0, busy: false });
  assert.deepEqual(at(.255), ['in-50-metres', 'turn-left']);
  assert.equal(at(.304), null); assert.equal(at(.299), null); assert.equal(at(.304), null);
  assert.equal(at(0, true), null); // a loop start next to its destination
  assert.deepEqual(at(route.distanceKm, true), ['arrived']);
  assert.equal(at(route.distanceKm, true), null); assert.equal(at(.8), null);
  navigator.reset();
  assert.deepEqual(at(.255), ['in-50-metres', 'turn-left']);
});

test('every prompt has a bundled clip', () => {
  for (const clip of VOICE_CLIPS) assert.ok(existsSync(`public/audio/navigation/${clip}.mp3`), clip);
});

function voiceContext() {
  const h = audioHarness();
  const context = Object.assign(h.context, { state: 'running', decodeAudioData: async () => ({ duration: 1 }) });
  return { ...h, context: context as unknown as AudioContext, sources: () => h.nodes.filter(node => node.kind === 'buffer-source') };
}

test('a phrase plays its clips back to back, and stop silences what is still queued', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new ArrayBuffer(8)));
  const h = voiceContext(), audio = new NavigationAudio(h.context);
  const phrase: VoiceClip[] = ['in-100-metres', 'turn-left'];
  audio.say(phrase); assert.equal(h.sources().length, 0); // still loading
  assert.equal(await audio.load(), true); assert.equal(audio.busy, false);
  audio.say(phrase); assert.equal(h.sources().length, 2); assert.equal(audio.busy, true);
  audio.say(['arrived']); assert.equal(h.sources().length, 2);
  audio.stop(); assert.equal(audio.busy, false);
  assert.ok(h.sources().every(source => source.stops === 1 && source.disconnects === 1));
  audio.say(phrase); h.advance(2.1); assert.equal(audio.busy, false);
  await audio.dispose(); await audio.dispose(); assert.equal(h.closes(), 1);
  audio.say(phrase); assert.equal(h.sources().length, 4);
});

test('a failed clip download can be retried', async t => {
  const h = voiceContext(), audio = new NavigationAudio(h.context);
  const failure = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  assert.equal(await audio.load(), false); assert.equal(audio.busy, true);
  failure.mock.restore();
  t.mock.method(globalThis, 'fetch', async () => new Response(new ArrayBuffer(8)));
  assert.equal(await audio.load(), true); assert.equal(audio.busy, false);
  await audio.dispose();
});
