'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCookieConsent } from './CookieBanner';
import { ArrowLeft, ArrowRight, BusFront, Check, MapPin, Navigation, Route, Search, SlidersHorizontal, X } from 'lucide-react';
import { homeDestinationVisible, homeTipBounds, placeTip, tipSteps, tours, type TipScreen, type TipTarget } from '@/lib/screenTips';

const icons = {
  search: Search, destination: MapPin, nearby: BusFront, tabs: Navigation,
  locations: Route, options: SlidersHorizontal, filters: SlidersHorizontal, submit: Navigation,
};

interface Props {
  screen: TipScreen;
  automatic: boolean;
  onPreview?: (target?: TipTarget) => void;
  onShown: (screen: TipScreen) => void;
  onDismiss: () => void;
}

export default function TipDialog({ screen, automatic, onPreview, onShown, onDismiss }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const id = useId();
  const mapAllowed = useCookieConsent() === 'accepted';
  const { label } = tours[screen];
  const steps = tipSteps(screen, automatic);
  const step = steps[index];
  const Icon = icons[step.target];
  const last = index === steps.length - 1;

  useLayoutEffect(() => {
    const element = dialog.current!;
    // The dialog chunk may have arrived after another interaction.
    if (automatic && ((screen === 'home' && (!homeDestinationVisible() || document.hidden ||
      document.activeElement?.matches('input, textarea, select'))) ||
      document.querySelector('dialog[open], [aria-modal="true"]') ||
      document.activeElement?.matches('input:not(:placeholder-shown), textarea'))) {
      onDismiss();
      return;
    }
    const scroll = window.scrollY;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    element.showModal();
    root.style.overflow = 'hidden';
    onShown(screen);
    return () => {
      element.close();
      root.style.overflow = overflow;
      if (screen === 'home') window.scrollTo({ top: scroll, behavior: 'instant' });
    };
  }, [screen, automatic, onShown, onDismiss]);

  useLayoutEffect(() => {
    onPreview?.(step.target);
    return () => onPreview?.();
  }, [onPreview, step]);

  useLayoutEffect(() => {
    const overlay = dialog.current!;
    const panel = card.current!;
    const body = content.current!;
    const highlight = spot.current!;
    const arrow = pointer.current!;
    const selector = `[data-tip="${step.target}"]`;
    panel.scrollTop = 0;
    function position() {
      if (!overlay.open) return;
      const height = overlay.clientHeight;
      const width = overlay.clientWidth;
      const target = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(node => node.offsetHeight > 0);
      let rect = target?.getBoundingClientRect();
      if (rect && screen === 'home' && step.target !== 'tabs') {
        const { top, bottom } = homeTipBounds(height, document.querySelector('[data-mobile-download-banner]')?.clientHeight ?? 0);
        if (rect.bottom > bottom || rect.top < top) {
          window.scrollBy({ top: rect.top - top, behavior: 'instant' });
          rect = target?.getBoundingClientRect();
        }
      }
      const layout = placeTip(rect?.height ? rect.top : -1, rect?.bottom ?? 0, height, body.offsetHeight);
      const center = rect ? rect.left + rect.width / 2 : width / 2;
      const left = Math.max(12, Math.min(center - panel.offsetWidth / 2, width - panel.offsetWidth - 12));
      panel.style.left = left + 'px';
      panel.style.top = layout.top + 'px';
      panel.style.maxHeight = layout.maxHeight + 'px';

      const focus = rect && layout.side !== 'center';
      highlight.hidden = arrow.hidden = !focus;
      overlay.style.backgroundColor = focus ? 'transparent' : 'rgb(15 28 54 / 62%)';
      if (rect && focus) {
        Object.assign(highlight.style, {
          left: rect.left - 4 + 'px', top: rect.top - 4 + 'px',
          width: rect.width + 8 + 'px', height: rect.height + 8 + 'px',
        });
        arrow.style.left = center - 8 + 'px';
        arrow.style.top = (layout.side === 'below' ? rect.bottom + 11 : rect.top - 27) + 'px';
      }
    }
    position();
    const resize = new ResizeObserver(position);
    const trackTargets = () => {
      for (const node of document.querySelectorAll(selector)) resize.observe(node);
    };
    for (const node of [overlay, document.body, body]) resize.observe(node);
    trackTargets();
    // The map and its menu may still be loading on a slow connection.
    const map = step.target === 'filters' && document.querySelector('[data-transit-map-screen]');
    const changes = new MutationObserver(trackTargets);
    if (map) changes.observe(map, { childList: true, subtree: true });
    window.addEventListener('scroll', position);
    return () => {
      changes.disconnect();
      resize.disconnect();
      window.removeEventListener('scroll', position);
    };
  }, [screen, step]);

  const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue';
  return createPortal(
    <dialog ref={dialog} aria-label={label + ' ipuçları'} aria-describedby={id}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onDismiss(); }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-brand-dark-blue backdrop:bg-transparent">
      <div aria-hidden="true" ref={spot}
        className={`pointer-events-none absolute border-2 border-brand-orange shadow-[0_0_0_9999px_rgb(15_28_54/62%)] ${step.target === 'tabs' || step.target === 'search' ? 'rounded-full' : 'rounded-2xl'}`} />
      <div aria-hidden="true" ref={pointer} className="pointer-events-none absolute size-4 rotate-45 rounded-sm bg-white" />
      <div ref={card} className="absolute w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-3xl bg-white shadow-2xl">
        <div ref={content} className="px-5 pt-3 pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className="grid size-8 place-items-center rounded-xl bg-orange-50 text-orange-700">
                <Icon aria-hidden="true" size={18} />
              </span>
              {label}
              <span aria-hidden="true" className="text-slate-500">{index + 1} / {steps.length}</span>
            </div>
            <button type="button" onClick={onDismiss} aria-label="İpuçlarını kapat"
              className={`${button} -mr-3 size-11 text-slate-500 hover:bg-slate-50`}><X aria-hidden="true" size={19} /></button>
          </div>
          <div aria-live="polite" aria-atomic="true" id={id}>
            <span className="sr-only">{index + 1}. adım, toplam {steps.length} adım. </span>
            <h2 className="mt-2 text-xl leading-6 font-bold">{step.title}</h2>
            <p className="mt-1.5 text-[15px] leading-[1.4] text-slate-700">{step.target === 'filters' && !mapAllowed
              ? 'Önizleme · Filtreler için çerez tercihlerinden haritayı açın.' : step.text}</p>
            {step.target === 'filters' && <span className="sr-only">Nasıl Gidilir, Tuvaletler, Nöbetçi Eczaneler, Otoparklar ve Kent Lokantaları.</span>}
          </div>
          <div className="mt-4 flex items-center justify-between gap-1">
            <button type="button" onClick={() => index ? setIndex(index - 1) : onDismiss()}
              className={`${button} -ml-2 hover:bg-slate-50`}>
              {index ? <><ArrowLeft aria-hidden="true" size={16} /> Geri</> : 'Atla'}
            </button>
            <div className="flex gap-1" aria-hidden="true">
              {steps.map(({ target }, i) => <span key={target} className={`h-1.5 rounded-full ${index === i ? 'w-5 bg-brand-orange' : 'w-1.5 bg-slate-200'}`} />)}
            </div>
            <button type="button" onClick={() => last ? onDismiss() : setIndex(index + 1)}
              className={`${button} min-w-24 bg-brand-dark-blue text-white hover:bg-slate-800`}>
              {last ? <>Bitir <Check aria-hidden="true" size={17} /></> : <>İleri <ArrowRight aria-hidden="true" size={17} /></>}
            </button>
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
