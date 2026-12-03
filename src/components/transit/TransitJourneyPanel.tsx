'use client';

import { ArrowLeft, ArrowRight, Navigation, X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import type { JourneyBoardingDetails } from '@/lib/transit/journey';

interface TransitJourneyPanelProps {
  stepNumber: number;
  stepCount: number;
  title: string;
  detail?: string;
  boarding?: JourneyBoardingDetails;
  status?: string;
  complete: boolean;
  canGoBack: boolean;
  onBack: () => void;
  onAdvance: () => void;
  advanceLabel: string;
  onStop: () => void;
}

function BoardingStopName({ name, code }: JourneyBoardingDetails['board']) {
  const stopCode = code?.trim();
  return (
    <>
      {name}
      {stopCode && (
        <>{' '}<span className="inline-block rounded bg-white px-1.5 text-xs font-medium text-gray-700 tabular-nums">Kod {stopCode}</span></>
      )}
    </>
  );
}

export default function TransitJourneyPanel({
  stepNumber, stepCount, title, detail, boarding, status, complete, canGoBack, onBack, onAdvance, advanceLabel, onStop,
}: TransitJourneyPanelProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section aria-labelledby={headingId} className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto]">
      <header className="flex items-center gap-2 border-b border-gray-100 px-3 py-1.5 text-brand-dark-blue">
        <Navigation aria-hidden="true" className="size-4 shrink-0" />
        <h2 ref={heading} id={headingId} tabIndex={-1} className="min-w-0 flex-1 rounded-sm text-sm leading-tight font-bold focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
          Yolculuk takibi
        </h2>
        {!complete && (
          <>
            <span className="shrink-0 text-xs text-gray-600 tabular-nums">Adım {stepNumber} / {stepCount}</span>
            <button type="button" aria-label="Yolculuğu bitir" title="Yolculuğu bitir" onClick={onStop}
              className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
              <X aria-hidden="true" className="size-5" />
            </button>
          </>
        )}
      </header>

      <div role="status" aria-live="polite" aria-atomic="true" className="min-h-0 overflow-y-auto overscroll-contain px-3 py-2.5">
        <p className="text-base leading-snug font-bold text-brand-dark-blue wrap-break-word">{title}</p>
        {detail && <p className="mt-1 text-sm leading-snug text-gray-700 wrap-break-word">{detail}</p>}
        {boarding && (
          <dl aria-label="Biniş ve aktarma bilgileri" className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-1 rounded-lg border border-blue-100 bg-blue-50/50 px-2.5 py-2 text-sm leading-snug text-brand-dark-blue">
            <dt className="text-xs font-medium text-gray-600">Biniş</dt>
            <dd className="font-semibold wrap-break-word"><BoardingStopName {...boarding.board} /></dd>
            <dt className="text-xs font-medium text-gray-600">Yön</dt>
            <dd className="wrap-break-word">{boarding.headsign?.trim() || 'Bilgi yok'}</dd>
            <dt className="text-xs font-medium text-gray-600">Kaç durak</dt>
            <dd className="tabular-nums">{boarding.stopCount} durak</dd>
            <dt className="text-xs font-medium text-gray-600">İniş</dt>
            <dd className="font-semibold wrap-break-word"><BoardingStopName {...boarding.alight} /></dd>
          </dl>
        )}
        {status && <p className="mt-1 text-xs leading-snug text-gray-600 wrap-break-word">{status}</p>}
      </div>

      <footer className="flex items-center justify-end gap-2 border-t border-gray-100 px-3 py-2">
        {!complete && canGoBack && (
          <button type="button" onClick={onBack}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-sm font-semibold text-brand-dark-blue hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
            <ArrowLeft aria-hidden="true" className="size-4" /> Önceki adım
          </button>
        )}
        <button type="button" onClick={complete ? onStop : onAdvance}
          className="inline-flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-soft-blue px-3 py-1 text-sm leading-tight font-semibold text-white hover:bg-brand-dark-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue">
          {complete ? 'Kapat' : advanceLabel}
          {!complete && <ArrowRight aria-hidden="true" className="size-4 shrink-0" />}
        </button>
      </footer>
    </section>
  );
}
