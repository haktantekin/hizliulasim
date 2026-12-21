'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { CircleHelp } from 'lucide-react';
import { mobileAgents, mobilePlatform } from '@/lib/mobileDownload';
import { seenKey, type TipScreen, type TipTarget } from '@/lib/screenTips';

const TipDialog = dynamic(() => import('./TipDialog'), { ssr: false });
const shown = new Set<TipScreen>();
const smallScreen = '(max-width: 767px)';

function subscribe(update: () => void) {
  const media = matchMedia(smallScreen);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

function isMobile() {
  return matchMedia(smallScreen).matches || !!mobilePlatform(navigator) || mobileAgents.app.test(navigator.userAgent);
}

function hasSeen(screen: TipScreen) {
  if (shown.has(screen)) return true;
  try {
    if (localStorage.getItem(seenKey(screen)) === '1') return true;
  } catch { /* Try tab storage. */ }
  try { return sessionStorage.getItem(seenKey(screen)) === '1'; } catch { return false; }
}

function remember(screen: TipScreen) {
  shown.add(screen);
  try { localStorage.setItem(seenKey(screen), '1'); } catch {
    try { sessionStorage.setItem(seenKey(screen), '1'); } catch { /* In-memory only. */ }
  }
}

interface Props {
  screen: TipScreen;
  auto?: boolean;
  onPreview?: (target?: TipTarget) => void;
}

export default function ScreenTips(props: Props) {
  const mobile = useSyncExternalStore(subscribe, isMobile, () => false);
  return mobile ? <TipsButton {...props} /> : null;
}

function TipsButton({ screen, auto = true, onPreview }: Props) {
  const [mode, setMode] = useState<'manual' | 'auto'>();
  const dismiss = useCallback(() => setMode(undefined), []);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = screen === 'home' ? 'Ana sayfa ipuçlarını aç' : 'Yol Tarifi ipuçlarını aç';

  useEffect(() => {
    if (!auto || hasSeen(screen)) return;
    const start = () => {
      if (document.hidden || !trigger.current?.getClientRects().length || hasSeen(screen)) return;
      setMode(current => current ?? 'auto');
    };
    if (document.hidden) {
      document.addEventListener('visibilitychange', start, { once: true });
      return () => document.removeEventListener('visibilitychange', start);
    }
    const frame = requestAnimationFrame(start);
    return () => cancelAnimationFrame(frame);
  }, [auto, screen]);

  return (
    <>
      <button ref={trigger} type="button" title={label} aria-label={label} aria-haspopup="dialog"
        className="grid size-11 shrink-0 place-items-center rounded-full text-brand-dark-blue hover:bg-orange-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
        onClick={() => setMode('manual')}>
        <CircleHelp aria-hidden="true" size={21} />
      </button>
      {mode && <TipDialog screen={screen} onPreview={onPreview} automatic={mode === 'auto'} onShown={remember} onDismiss={dismiss} />}
    </>
  );
}
