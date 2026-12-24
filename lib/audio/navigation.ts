import { VOICE_CLIPS, type VoiceClip } from '../navigationVoice';

/** Plays the recorded road prompts. Clips of one phrase are scheduled on the
 * audio clock, so "In 100 metres" runs straight into "turn left". */
export class NavigationAudio {
  private master: GainNode;
  private clips = new Map<VoiceClip, AudioBuffer>();
  private sources: AudioBufferSourceNode[] = [];
  private busyUntil = 0;
  private loading: Promise<boolean> | null = null;
  private fetchController = new AbortController();
  private disposed = false;

  constructor(private context: AudioContext) {
    this.master = context.createGain();
    this.master.connect(context.destination);
  }

  start() { return this.context.resume(); }

  /** Resolves to false when a clip fails; a later call tries again. */
  load(): Promise<boolean> {
    this.loading ??= Promise.all(VOICE_CLIPS.map(async clip => {
      const response = await fetch(`/audio/navigation/${clip}.mp3`, { signal: this.fetchController.signal });
      if (!response.ok) throw new Error('Voice prompt unavailable');
      return [clip, await this.context.decodeAudioData(await response.arrayBuffer())] as const;
    })).then(entries => {
      if (this.disposed) return false;
      this.clips = new Map(entries);
      return true;
    }).catch(() => { this.loading = null; return false; });
    return this.loading;
  }

  get busy() { return !this.clips.size || this.context.state !== 'running' || this.context.currentTime < this.busyUntil; }

  say(phrase: VoiceClip[]) {
    if (this.disposed || this.busy) return;
    this.release();
    let at = this.context.currentTime + .02;
    for (const clip of phrase) {
      const source = this.context.createBufferSource();
      source.buffer = this.clips.get(clip)!;
      source.connect(this.master);
      source.start(at);
      at += source.buffer.duration;
      this.sources.push(source);
    }
    this.busyUntil = at;
  }

  private release() {
    for (const source of this.sources) { source.stop(); source.disconnect(); }
    this.sources = [];
  }

  /** Silence the current phrase and anything scheduled after it. */
  stop() { if (this.disposed) return; this.release(); this.busyUntil = 0; }

  async dispose() {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.fetchController.abort();
    this.master.disconnect();
    await this.context.close();
  }
}
