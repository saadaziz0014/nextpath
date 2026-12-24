import type { DrivingRoute } from './routes';

export const MANEUVER_PROMPTS = ['turn-left', 'turn-right', 'keep-left', 'keep-right', 'continue-straight', 'u-turn', 'roundabout'] as const;
export type ManeuverPrompt = typeof MANEUVER_PROMPTS[number];
export const DISTANCE_PROMPTS = { 500: 'in-500-metres', 100: 'in-100-metres', 50: 'in-50-metres' } as const;
export const VOICE_CLIPS = [...Object.values(DISTANCE_PROMPTS), ...MANEUVER_PROMPTS, 'arrived', 'off-route'] as const;
export type VoiceClip = typeof VOICE_CLIPS[number];

/** Choose the recorded instruction for a Mapbox maneuver. Null means that the
 *  recording has nothing accurate to say, so the step stays text-only. */
export function maneuverPrompt(type = '', modifier = ''): ManeuverPrompt | null {
  if (['depart', 'arrive', 'notification', 'exit roundabout', 'exit rotary'].includes(type)) return null;
  if (['roundabout', 'rotary', 'roundabout turn'].includes(type)) return 'roundabout';
  if (modifier === 'uturn') return 'u-turn';
  if (modifier === 'straight') return 'continue-straight';
  const side = modifier.endsWith('left') ? 'left' : modifier.endsWith('right') ? 'right' : null;
  if (!side) return null;
  const slight = modifier.startsWith('slight');
  // A road that only changes its name on a gentle bend has no fork to keep to.
  if (type === 'new name' && slight) return 'continue-straight';
  return slight || ['fork', 'merge', 'off ramp'].includes(type) ? `keep-${side}` : `turn-${side}`;
}

export interface VoiceGuidanceInput {
  route: DrivingRoute;
  km: number | null; // matched route position; null while off the route
  located: boolean; // false until the car is placed on a loaded road
  arrived: boolean;
  speedMps: number;
  now: number; // milliseconds
  busy: boolean; // a prompt is still playing or the clips are not ready
}

const TIERS = [500, 100, 50] as const;
const TIER_WINDOW = .8; // "In 500 metres" is only said between 400 and 500 metres.
const PASSED_KM = .003; // matches the on-screen routeGuidance tolerance.
const OFF_ROUTE_MS = 2000;

/** Decides when a planned drive speaks. It is evaluated with each HUD update
 *  and returns the clips to play back to back, or null to stay quiet. */
export class VoiceNavigator {
  private step = -1;
  private spoken = new Set<number>();
  private offSince: number | null = null;
  private offSpoken = false;
  private finished = false;

  reset() { this.step = -1; this.spoken.clear(); this.offSince = null; this.offSpoken = false; this.finished = false; }

  next({ route, km, located, arrived, speedMps, now, busy }: VoiceGuidanceInput): VoiceClip[] | null {
    if (!located || this.finished) return null;
    // A loop can start beside its destination, so arrival also needs progress.
    if (arrived && km !== null && km >= route.distanceKm - .05) {
      if (busy) return null;
      this.finished = true;
      return ['arrived'];
    }
    const speed = Math.abs(speedMps);
    if (km === null) {
      this.offSince ??= now;
      // Matching can drop out briefly while turning through a junction.
      if (busy || this.offSpoken || speed < 1 || now - this.offSince < OFF_ROUTE_MS) return null;
      this.offSpoken = true;
      return ['off-route'];
    }
    this.offSince = null;
    if (this.offSpoken) { this.offSpoken = false; this.step = -1; }

    const index = route.maneuvers.findIndex(maneuver => maneuver.prompt && maneuver.km >= km - PASSED_KM);
    if (index < 0) return null;
    const { km: at, prompt } = route.maneuvers[index];
    const metres = Math.max(0, at - km) * 1000;
    if (index !== this.step) {
      const steppedBack = index < this.step;
      this.step = index;
      this.spoken.clear();
      // Position jitter just past a corner must not repeat the finished turn.
      if (steppedBack && metres < 20) TIERS.forEach(tier => this.spoken.add(tier));
    }
    if (busy || !prompt) return null;

    const tier = TIERS.find(tier => metres <= tier && metres >= tier * TIER_WINDOW);
    const announcedClose = this.spoken.has(100) || this.spoken.has(50);
    if (tier && !this.spoken.has(tier)) {
      // Going straight on needs no countdown: one notice is enough.
      if (prompt === 'continue-straight' && (tier === 500 || announcedClose)) return null;
      const seconds = prompt === 'roundabout' ? 3.5 : 2.5;
      if (metres >= speed * seconds) { this.spoken.add(tier); return [DISTANCE_PROMPTS[tier], prompt]; }
    }
    // Fast playback, or a turn right after another: no time for the distance.
    const close = metres < 40 || metres <= 100 && metres < speed * 2.5;
    if (close && !announcedClose) { this.spoken.add(100).add(50); return [prompt]; }
    return null;
  }
}
