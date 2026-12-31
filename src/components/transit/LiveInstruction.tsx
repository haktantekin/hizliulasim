'use client';

import { useEffect, useRef, useState } from 'react';
import { BusFront, CircleAlert, Footprints, LogOut, MapPin, Route, Volume2, VolumeX } from 'lucide-react';
import { formatTransitDistance } from '@/lib/transit/distance';
import type { LiveCue } from '@/lib/transit/live-guidance';

const icons = { walk: Footprints, board: BusFront, ride: Route, prepare: MapPin, exit: LogOut, check: CircleAlert };

export default function LiveInstruction({ cue }: { cue?: LiveCue }) {
  const [voice, setVoice] = useState<SpeechSynthesisVoice>();
  const [deviceVoice, setDeviceVoice] = useState<MessagePort>();
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const speaking = useRef<SpeechSynthesisUtterance | null>(null);
  // WebView may not expose the browser Speech API. An app with an installed
  // offline Turkish voice can hand the top-level planner a dedicated port.
  useEffect(() => {
    const read = () => {
      const port = (window as Window & { huNavigationVoice?: MessagePort }).huNavigationVoice;
      if (port instanceof MessagePort) setDeviceVoice(port);
    };
    read();
    window.addEventListener('hu-voice-ready', read);
    window.dispatchEvent(new Event('hu-voice-request'));
    return () => window.removeEventListener('hu-voice-ready', read);
  }, []);
  useEffect(() => {
    // Only offer on-device speech. Street names and destinations stay on the device.
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
    const update = () => setVoice(synth.getVoices().find(v => v.localService && /^tr(-|_|$)/i.test(v.lang)));
    update();
    synth.addEventListener('voiceschanged', update);
    return () => synth.removeEventListener('voiceschanged', update);
  }, []);

  // A change of instruction is announced once. GPS distance ticks never interrupt it.
  const message = cue && (cue.kind === 'walk' ? cue.title : cue.title + '. ' + cue.hint);
  useEffect(() => {
    if (voice || !deviceVoice || !enabled || !message || document.hidden) return;
    const failed = (event: MessageEvent) => {
      if (event.data === 'error') { setEnabled(false); setFailed(true); }
    };
    deviceVoice.addEventListener('message', failed);
    deviceVoice.start();
    deviceVoice.postMessage(message);
    return () => {
      deviceVoice.removeEventListener('message', failed);
      deviceVoice.postMessage('');
    };
  }, [voice, deviceVoice, enabled, message]);
  useEffect(() => {
    if (!voice || !enabled || !message || document.hidden) return;
    const speech = new SpeechSynthesisUtterance(message);
    speech.lang = voice.lang;
    speech.voice = voice;
    speaking.current = speech;
    speech.onend = () => { if (speaking.current === speech) speaking.current = null; };
    speech.onerror = () => {
      if (speaking.current !== speech) return;
      speaking.current = null;
      setEnabled(false);
      setFailed(true);
    };
    window.speechSynthesis.speak(speech);
    return () => {
      if (speaking.current !== speech) return;
      speaking.current = null;
      window.speechSynthesis.cancel();
    };
  }, [voice, enabled, message]);

  if (!cue) return null;
  const Icon = icons[cue.kind];
  const color = cue.kind === 'exit' || cue.kind === 'prepare' ? 'bg-[#9a400c]'
    : cue.kind === 'check' ? 'bg-[#7c4a11]' : 'bg-[#075957]';
  return (
    <div data-guidance={cue.kind} className={`flex items-start gap-2.5 px-3 py-2.5 text-white ${color}`}>
      <Icon aria-hidden="true" className="mt-1 size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-white" />Canlı yönlendirme</span>
          {cue.meters != null && <span className="font-bold tabular-nums">
            {cue.alongPath ? '' : '≈ '}{formatTransitDistance(cue.meters)}
          </span>}
        </div>
        <div role="status" aria-atomic="true" className="wrap-break-word">
          <p className="mt-0.5 text-base font-bold leading-tight">{cue.title}</p>
          <p className="mt-1 text-xs leading-snug">{cue.hint}</p>
        </div>
        {failed && <p className="mt-1 text-xs">Ses başlatılamadı. Tekrar deneyebilirsin.</p>}
      </div>
      {(voice || deviceVoice) && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15 focus-visible:outline-2"
        aria-label="Sesli yönlendirme" aria-pressed={enabled} onClick={() => { setFailed(false); setEnabled(!enabled); }}>
        {enabled ? <Volume2 aria-hidden="true" className="size-5" /> : <VolumeX aria-hidden="true" className="size-5" />}
      </button>}
    </div>
  );
}
