'use client';

import { metroCode, stopCaption, stopLabel as favoriteLabel } from '@/lib/transit/metro-favorites';
import StopAlertButton from '@/components/transit/StopAlertButton';
import { Briefcase, BusFront, TrainFront, House, Navigation, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { SavedTransit, SavedTransitStop, TransitShortcut } from '@/lib/transit/saved-transit';

const shortcuts = [
  { key: 'home', label: 'Ev', icon: House },
  { key: 'work', label: 'İş', icon: Briefcase },
] as const;

const shortcutButton = 'inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold whitespace-nowrap text-brand-dark-blue shadow-sm hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-50 sm:gap-1.5 sm:px-2.5 sm:text-sm';
const iconButton = 'grid size-10 shrink-0 place-items-center rounded-lg text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50';

interface TransitSavedShortcutsProps {
  saved: SavedTransit;
  ready: boolean;
  authLoading: boolean;
  onShortcut: (key: TransitShortcut) => void;
  onShowSaved: () => void;
}

export default function TransitSavedShortcuts({ saved, ready, authLoading, onShortcut, onShowSaved }: TransitSavedShortcutsProps) {
  return (
    <div role="group" aria-label="Kayıtlı yer kısayolları" className="pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-1.5">
      {shortcuts.map(({ key, label, icon: Icon }) => (
        <button
          key={key} type="button" data-saved-shortcut={key} disabled={!ready}
          title={saved.places[key] ? `${label} adresine yol tarifi` : `${label} adresi ekle`}
          onClick={() => onShortcut(key)} className={shortcutButton}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {label}
          {!saved.places[key] && <Plus aria-hidden="true" className="size-3 shrink-0 text-gray-500" />}
        </button>
      ))}
      <button type="button" data-saved-shortcut="stops" disabled={authLoading} onClick={onShowSaved} className={shortcutButton}>
        <Star aria-hidden="true" className={`size-4 shrink-0 ${saved.stops.length ? 'fill-amber-300 text-amber-600' : ''}`} />
        Favori Duraklar
      </button>
    </div>
  );
}

export type TransitSavedPanelView = { kind: 'stops' } | { kind: 'place'; shortcut: TransitShortcut };

interface TransitSavedPanelProps {
  panel: TransitSavedPanelView;
  saved: SavedTransit;
  ready: boolean;
  error: string | null;
  isAccount: boolean;
  isSaving: boolean;
  locationField?: ReactNode;
  canSave?: boolean;
  message?: string;
  onRetry: () => void;
  onClose: () => void;
  onSavePlace: () => void;
  onEditPlace: (key: TransitShortcut) => void;
  onRemovePlace: (key: TransitShortcut) => void;
  onStopSelected: (stop: SavedTransitStop) => void;
  onRemoveStop: (stop: SavedTransitStop) => void;
}

export function TransitSavedPanel({
  panel, saved, ready, error, isAccount, isSaving, locationField, canSave, message,
  onRetry, onClose, onSavePlace, onEditPlace, onRemovePlace, onStopSelected, onRemoveStop,
}: TransitSavedPanelProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const editor = panel.kind === 'place' ? shortcuts.find(({ key }) => key === panel.shortcut) : undefined;
  const title = editor ? `${editor.label} adresi` : 'Favori Duraklar';
  const HeaderIcon = editor?.icon ?? Star;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [title]);

  return (
    <section
      aria-labelledby={headingId}
      className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto]"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="flex items-center gap-2 border-b border-gray-100 px-3 py-1.5 text-brand-dark-blue">
        <HeaderIcon aria-hidden="true" className="size-4 shrink-0" />
        <h2 ref={heading} id={headingId} tabIndex={-1} className="min-w-0 flex-1 rounded-sm text-base font-bold focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
          {title}
        </h2>
        <button type="button" aria-label={`${title} panelini kapat`} title="Kapat" onClick={onClose} className={iconButton}>
          <X aria-hidden="true" className="size-5" />
        </button>
      </header>

      <div className="min-h-0 overflow-y-auto overscroll-contain p-3">
        {message && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-800">{message}</p>}
        {error ? (
          <div className="rounded-lg bg-red-50 px-2.5 py-2 text-sm text-red-800">
            <p role="alert">{error}</p>
            <button type="button" onClick={onRetry} className="min-h-10 font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
              Tekrar dene
            </button>
          </div>
        ) : !ready ? (
          <p role="status" className="text-sm text-gray-600">Kayıtlar yükleniyor…</p>
        ) : editor ? (
          <div className="[&_[role=listbox]]:static [&_[role=listbox]]:max-h-none">
            {locationField}
          </div>
        ) : (
          <>
            {saved.stops.length ? (
              <ul aria-label="Kayıtlı duraklar" className="grid gap-1.5">
                {saved.stops.map((stop) => {
                  const stopLabel = favoriteLabel(stop);
                  const Icon = metroCode(stop.id) ? TrainFront : BusFront;
                  const caption = stopCaption(stop);
                  return (
                    <li key={stop.id} className="flex items-center gap-1 rounded-xl border border-gray-200 bg-slate-50 p-1">
                      <button
                        type="button" aria-label={`${stopLabel} durağına yol tarifi`} onClick={() => onStopSelected(stop)}
                        className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
                      >
                        <Icon aria-hidden="true" className="size-4 shrink-0" />
                        <span className="grid min-w-0 flex-1 gap-0.5">
                          <span className="text-sm leading-snug font-semibold wrap-break-word">{stop.name}</span>
                          {caption && <span className="text-xs text-gray-600">{caption}</span>}
                        </span>
                        <Navigation aria-hidden="true" className="size-3.5 shrink-0" />
                      </button>
                      <StopAlertButton stop={stop} />
                      <button type="button" aria-label={`${stopLabel} durağını favorilerden kaldır`} title="Favorilerden kaldır" disabled={isSaving}
                        onClick={() => {
                          onRemoveStop(stop);
                          heading.current?.focus({ preventScroll: true });
                        }} className={iconButton}>
                        <Trash2 aria-hidden="true" className="size-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-gray-700">Ana sayfadan otobüs durağı veya metro istasyonu kaydedebilirsin.</p>
            )}

            <h3 className="mt-3 mb-1.5 text-xs font-semibold text-gray-700">Ev ve İş</h3>
            <ul className="grid gap-1.5">
              {shortcuts.map(({ key, label, icon: Icon }) => {
                const place = saved.places[key];
                const EditIcon = place ? Pencil : Plus;
                return (
                  <li key={key} className="flex items-center gap-1 rounded-xl border border-gray-200 p-1">
                    <button type="button" aria-label={`${label} adresini ${place ? 'değiştir' : 'ekle'}`} onClick={() => onEditPlace(key)}
                      className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
                      <Icon aria-hidden="true" className="size-4 shrink-0" />
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="text-sm leading-snug font-semibold">{label}</span>
                        <span className="text-xs leading-snug text-gray-600 wrap-break-word">{place?.name ?? 'Adres ekle'}</span>
                      </span>
                      <EditIcon aria-hidden="true" className="size-4 shrink-0" />
                    </button>
                    {place && (
                      <button type="button" aria-label={`${label} adresini kaldır`} title="Adresi kaldır" disabled={isSaving} onClick={() => {
                        onRemovePlace(key);
                        heading.current?.focus({ preventScroll: true });
                      }} className={iconButton}>
                        <Trash2 aria-hidden="true" className="size-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {ready && <p className="mt-2 text-xs text-gray-600">{isAccount ? 'Kayıtlar hesabında saklanır.' : 'Kayıtlar bu cihazda saklanır.'}</p>}
      </div>

      {editor && (
        <footer className="border-t border-gray-100 p-2.5">
          <button type="button" disabled={!canSave || !ready || isSaving} onClick={onSavePlace}
            className="min-h-10 w-full rounded-lg bg-brand-soft-blue px-3 text-sm font-semibold text-white hover:bg-brand-dark-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:cursor-not-allowed disabled:opacity-50">
            {isSaving ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        </footer>
      )}
    </section>
  );
}
