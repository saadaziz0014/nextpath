// Splits audio/navigation_voice_prompts.wav into the clips the road simulator plays.
// Needs ffmpeg on PATH. The recording must hold the prompts below, in this order,
// with at least 0.4 seconds of silence between them.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const SOURCE = 'audio/navigation_voice_prompts.wav';
const OUTPUT = 'public/audio/navigation';
const PROMPTS = ['in-500-metres', 'in-100-metres', 'in-50-metres', 'turn-left', 'turn-right', 'keep-left', 'keep-right', 'continue-straight', 'u-turn', 'roundabout', 'arrived', 'off-route'];
const LEAD = .04, TAIL = .1; // seconds kept around the speech

function ffmpeg(args) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', ...args], { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
  return result.stderr;
}

const log = ffmpeg(['-i', SOURCE, '-af', 'silencedetect=noise=-45dB:d=0.4', '-f', 'null', '-']);
const [, hours, minutes, seconds] = log.match(/Duration: (\d+):(\d+):([\d.]+)/);
const duration = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
const speech = [];
let start = 0;
for (const [, edge, value] of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
  if (edge === 'end') start = Number(value);
  else { if (Number(value) - start > .1) speech.push([start, Number(value)]); start = duration; }
}
if (duration - start > .1) speech.push([start, duration]);
if (speech.length !== PROMPTS.length) throw new Error(`Expected ${PROMPTS.length} prompts but found ${speech.length}.`);

mkdirSync(OUTPUT, { recursive: true });
speech.forEach(([from, to], index) => {
  const begin = Math.max(0, from - LEAD), length = Math.min(duration, to + TAIL) - begin;
  // The recording peaks at full scale, so leave headroom for MP3 encoding.
  const filter = `atrim=start=${begin}:duration=${length},asetpts=PTS-STARTPTS,volume=-2dB,afade=t=in:d=0.01,afade=t=out:st=${length - .03}:d=0.03`;
  ffmpeg(['-y', '-i', SOURCE, '-af', filter, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '64k', `${OUTPUT}/${PROMPTS[index]}.mp3`]);
  console.log(`${PROMPTS[index]}.mp3 ${length.toFixed(2)} s`);
});
