'use client';

import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Map, Navigation, Share2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { formatTransitDistance } from '@/lib/transit/distance';
import type { FollowTarget } from '@/lib/transit/journey-follow';
import type { JourneyBoardingDetails } from '@/lib/transit/journey';
import type { JourneyWalkGuide } from './useJourneyWalk';
import type { LiveCue } from '@/lib/transit/live-guidance';
import LiveInstruction from './LiveInstruction';
import TransitLiveJourneyShareControls, { type JourneyShareControls } from './TransitLiveJourneyShareControls';

interface TransitJourneyPanelProps {
  stepNumber: number;
  stepCount: number;
  title: string;
  detail?: string;
  boarding?: JourneyBoardingDetails;
  status?: string;
  target?: FollowTarget;
  cue?: LiveCue;
  retryLocation?: () => void;
  complete: boolean;
  canGoBack: boolean;
  onBack: () => void;
  onAdvance: () => void;
  advanceLabel: string;
  advanceDisabled?: boolean;
  onStop: () => void;
  alightingChoices?: { previous?: { name: string }; next?: { name: string } };
  onChangeAlighting: (direction: 'previous' | 'next') => void;
  replanning: boolean;
  share?: JourneyShareControls;
  walk: JourneyWalkGuide | null;
  destination?: string;
  overview: boolean;
  onToggleMap?: () => void;
  notices?: string[];
}

const alightingDirections = [
  { key: 'previous', label: 'Önceki iniş durağı', Icon: ArrowLeft },
  { key: 'next', label: 'Sonraki iniş durağı', Icon: ArrowRight },
] as const;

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

function WalkDirections({ walk, live }: { walk: JourneyWalkGuide; live: boolean }) {
  const { path, turn, index, select, meters, tracking, liveIndex } = walk;
  if (!path?.turns?.length || !turn) {
    return <p className="mt-1 text-xs text-gray-600">{path === undefined
      ? 'Yürüyüş yolu hesaplanıyor…' : 'Sokak tarifi alınamadı. Planlanan yürüyüşü takip ediyorsun.'}</p>;
  }
  const next = path.turns[index + 1];
  const preview = !live || index !== liveIndex;
  if (!preview && path.turns.length === 1) return null;
  const button = 'grid size-9 shrink-0 place-items-center rounded-lg bg-white text-brand-dark-blue disabled:opacity-35';
  return (
    <div className="mt-1.5 rounded-xl border border-blue-100 bg-blue-50 px-2.5 py-2 text-brand-dark-blue">
      <div className="flex items-center justify-between gap-1">
        <div className="text-xs font-medium tabular-nums">
          {tracking && index !== liveIndex ? 'Önizleme' : 'Yürüyüş'} · {index + 1}/{path.turns.length}
          {preview && <strong className="block text-sm">{formatTransitDistance(meters ?? turn.meters)}</strong>}
        </div>
        {tracking && index !== liveIndex && (
          <button type="button" onClick={() => select(liveIndex)} className="text-xs font-semibold underline">Konumuma dön</button>
        )}
        {path.turns.length > 1 && (
          <div className="flex gap-1.5">
            <button aria-label="Önceki yürüyüş yönü" type="button" className={button} disabled={!index} onClick={() => select(index - 1)}>
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button aria-label="Sonraki yürüyüş yönü" type="button" className={button} disabled={!next} onClick={() => select(index + 1)}>
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          </div>
        )}
      </div>
      {preview && <p className="mt-1 text-sm leading-snug font-bold wrap-break-word">{turn.instruction}</p>}
      {preview && next && <p className="mt-1 text-xs leading-snug text-gray-700 wrap-break-word"><span className="font-semibold">Sonra</span> · {next.instruction}</p>}
    </div>
  );
}

export default function TransitJourneyPanel({
  stepNumber, stepCount, title, detail, boarding, target, retryLocation, status, complete, canGoBack, onBack, onAdvance, advanceLabel, advanceDisabled, onStop,
  alightingChoices, onChangeAlighting, replanning, share, walk, destination, overview, onToggleMap, notices, cue,
}: TransitJourneyPanelProps) {
  const headingId = useId();
  const shareId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const sharing = share?.phase === 'active';
  const automatic = cue && (cue.kind === 'board' || cue.kind === 'ride' || cue.kind === 'prepare');
  const scrollArea = useRef<HTMLDivElement>(null);
  const walkTitle = boarding ? `${boarding.board.name} durağına yürü`
    : destination && destination !== 'Hedef' ? `${destination} yönünde yürü` : title;
  const info = [...new Set([...(notices ?? []), walk?.path?.copyright, ...(walk?.path?.warnings ?? [])].filter(Boolean))];
  useEffect(() => {
    scrollArea.current?.scrollTo(0, 0);
  }, [stepNumber, complete]);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section data-hu-journey aria-labelledby={headingId} className="grid min-h-0 min-w-0 grid-rows-[auto_auto_minmax(0,1fr)_auto] [@media(max-height:580px)]:block [@media(max-height:580px)]:overflow-y-auto">
      <header className="flex items-center gap-2 border-b border-gray-100 px-3 py-1.5 text-brand-dark-blue">
        <Navigation aria-hidden="true" className="size-4 shrink-0" />
        <h2 ref={heading} id={headingId} tabIndex={-1} className="min-w-0 flex-1 rounded-sm text-sm leading-tight font-bold focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
          {complete ? 'Yolculuk takibi' : <><span className="sr-only">Yolculuk takibi </span>Adım {stepNumber} / {stepCount}</>}
        </h2>
        {!complete && (
          <>
            {onToggleMap && (
              <button type="button" onClick={onToggleMap} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-blue-50 px-2 text-xs font-semibold">
                <Map aria-hidden="true" className="size-4" />{overview ? 'Adıma dön' : 'Tüm rota'}
              </button>
            )}
            {share && <button type="button" aria-label={sharing ? 'Canlı paylaşım açık' : 'Canlı yolculuğu paylaş'}
              aria-expanded={shareOpen} aria-controls={shareId} onClick={() => setShareOpen((open) => !open)}
              className={`relative grid size-9 shrink-0 place-items-center rounded-lg hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue ${sharing ? 'bg-blue-100' : ''}`}>
              <Share2 aria-hidden="true" className="size-4" />
              {sharing && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-emerald-600" />}
            </button>}
            <button type="button" aria-label="Yolculuğu bitir" title="Yolculuğu bitir" onClick={onStop}
              className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
              <X aria-hidden="true" className="size-5" />
            </button>
          </>
        )}
      </header>
      <div><LiveInstruction cue={cue} /></div>

      <div ref={scrollArea} className="min-h-0 overflow-y-auto overscroll-contain px-3 py-2.5">
        <div id={shareId} hidden={complete || !shareOpen} className="mb-2">
          {share && shareOpen && !complete && <TransitLiveJourneyShareControls share={share} />}
        </div>
        {(status || retryLocation) && (
          <div className={retryLocation ? 'mb-2 rounded-xl bg-amber-50 px-2.5 pt-2 text-amber-950' : 'mb-1 text-gray-600'}>
            {status && <p role="status" className="text-xs leading-snug wrap-break-word">{status}</p>}
            {retryLocation && <button type="button" className="min-h-10 text-sm font-semibold underline" onClick={retryLocation}>Konumu tekrar dene</button>}
          </div>
        )}
        <div role="status" aria-live={cue ? 'off' : 'polite'} aria-atomic="true">
          {cue?.exitNode && <p className="mb-2 text-xs text-gray-600">
            Hedefe yakın çıkış önerisi · <a className="underline" href={`https://www.openstreetmap.org/node/${cue.exitNode}`}
              target="_blank" rel="noreferrer">© OpenStreetMap katkıcıları</a>. Güncel tabelaları takip et.
          </p>}
          {(!cue || (walk && cue.kind === 'walk' && walk.tracking && walk.path?.turns?.[walk.liveIndex + 1])) &&
            <p className="text-base leading-snug font-bold text-brand-dark-blue wrap-break-word">{walk ? walkTitle : title}</p>}
          {walk && <WalkDirections walk={walk} live={cue?.kind === 'walk' && walk.tracking} />}
          {walk && boarding && <p className="mt-1.5 text-sm text-gray-700">Durakta {boarding.headsign && `${boarding.headsign} yönündeki `}<strong>{boarding.lineCode}</strong> hattına bin.</p>}
          {target && !cue && (
            <div className="mt-1.5 rounded-xl bg-blue-50 px-2.5 py-2 text-sm text-brand-dark-blue">
              {target.near && <p className="mb-1 flex items-center gap-1.5 text-xs">
                <span className="size-2 shrink-0 rounded-full bg-blue-600" />
                <span>Şu an {target.near} yakınındasın</span>
              </p>}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span>{target.label}</span>
                {target.meters != null && <span aria-label="Kuş uçuşu mesafe" className="font-semibold tabular-nums">≈ {formatTransitDistance(target.meters)}</span>}
              </div>
              <p className="font-bold wrap-break-word">{target.name}</p>
            </div>
          )}
          {detail && !walk?.path && !cue && <p className="mt-1 text-sm leading-snug text-gray-700 wrap-break-word">{detail}</p>}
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
          {info.map((notice) => <p key={notice} className="mt-1 text-xs text-gray-600">{notice}</p>)}
        </div>
        {(alightingChoices?.previous || alightingChoices?.next) && (
          <div role="group" aria-label="İniş durağını değiştir" className="mt-2 flex flex-wrap gap-1.5">
            {alightingDirections.map(({ key, label, Icon }) => {
              const stop = alightingChoices[key];
              return stop && (
                <button key={key} type="button" disabled={replanning} onClick={() => onChangeAlighting(key)}
                  aria-label={`${label}: ${stop.name}`}
                  className="flex min-h-10 min-w-0 flex-1 basis-28 items-center gap-1.5 rounded-lg border border-blue-100 bg-white px-2 py-1.5 text-left text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50">
                  <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="min-w-0 text-xs leading-tight wrap-break-word">
                    <span className="block text-[11px] text-gray-600">{label}</span>
                    <span className="font-semibold">{stop.name}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {automatic && <button type="button" onClick={onAdvance} disabled={replanning || advanceDisabled}
          className="mt-1 min-h-10 text-xs font-semibold text-brand-dark-blue underline">Adımı elle ilerlet</button>}
      </div>

      <footer className="flex items-center justify-end gap-2 border-t border-gray-100 px-3 py-2">
        {!complete && canGoBack && (
          <button type="button" onClick={onBack} disabled={replanning}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-sm font-semibold text-brand-dark-blue hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50">
            <ArrowLeft aria-hidden="true" className="size-4" /> Önceki adım
          </button>
        )}
        {automatic ? (
          <span className="flex min-h-10 flex-1 items-center justify-center gap-2 text-center text-xs font-semibold text-brand-dark-blue">
            <Navigation aria-hidden="true" className="size-4 shrink-0" />
            {cue.kind === 'board' ? 'Binişin konumla takip ediliyor' : cue.kind === 'prepare' ? 'İnişin yaklaştı' : 'İnişin yaklaşınca haber vereceğiz'}
          </span>
        ) : <button type="button" onClick={complete ? onStop : onAdvance} disabled={!complete && (replanning || advanceDisabled)}
          className="inline-flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-soft-blue px-3 py-1 text-sm leading-tight font-semibold text-white hover:bg-brand-dark-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-50">
          {complete ? 'Kapat' : advanceLabel}
          {!complete && <ArrowRight aria-hidden="true" className="size-4 shrink-0" />}
        </button>}
      </footer>
    </section>
  );
}
