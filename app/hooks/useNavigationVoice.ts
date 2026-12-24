'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { NavigationAudio } from '@/lib/audio/navigation';
import { VoiceNavigator, type VoiceGuidanceInput } from '@/lib/navigationVoice';

export type NavigationUpdate = Omit<VoiceGuidanceInput, 'busy'> & { paused: boolean };

/** Spoken directions for planned drives. Updates are imperative, like the
 * other vehicle audio, and never cause React renders. */
export function useNavigationVoice(hasRoute: boolean) {
  const engine = useRef<NavigationAudio | null>(null);
  const navigator = useRef(new VoiceNavigator());
  const enabledRef = useRef(true);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => () => { const old = engine.current; engine.current = null; void old?.dispose().catch(() => {}); }, []);

  const unlock = useCallback(() => {
    if (!enabledRef.current) return;
    try {
      const audio = engine.current ??= new NavigationAudio(new AudioContext());
      void Promise.all([audio.start(), audio.load()]).then(([, loaded]) => {
        if (engine.current === audio) setError(loaded ? '' : 'Voice directions could not load. Turn them off and on to retry.');
      }).catch(() => { if (engine.current === audio) setError('Voice directions could not start. Turn them off and on to retry.'); });
    } catch { setError('Voice directions are unavailable in this browser.'); }
  }, []);

  // Browsers only start audio from a gesture. The first key or tap after a
  // route is built is normally the one that starts the drive.
  useEffect(() => {
    if (!hasRoute || !enabled) return;
    const events = ['pointerup', 'keydown'] as const;
    const remove = () => events.forEach(event => window.removeEventListener(event, gesture));
    const gesture = () => { remove(); unlock(); };
    events.forEach(event => window.addEventListener(event, gesture));
    return remove;
  }, [hasRoute, enabled, unlock]);

  const update = useCallback(({ paused, ...input }: NavigationUpdate) => {
    const audio = engine.current;
    if (paused) { audio?.stop(); return; }
    // Keep tracking while muted, so unmuting never replays a passed prompt.
    const phrase = navigator.current.next({ ...input, busy: enabledRef.current && (!audio || audio.busy) });
    if (phrase && enabledRef.current) audio?.say(phrase);
  }, []);
  const reset = useCallback(() => { navigator.current.reset(); engine.current?.stop(); }, []);
  const toggle = useCallback(() => {
    enabledRef.current = !enabledRef.current;
    setEnabled(enabledRef.current);
    if (enabledRef.current) unlock(); else { engine.current?.stop(); setError(''); }
  }, [unlock]);

  return { enabled, error, update, reset, toggle };
}
