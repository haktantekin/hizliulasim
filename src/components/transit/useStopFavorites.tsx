'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Star } from 'lucide-react';
import StopAlertButton from './StopAlertButton';
import AuthModal from '@/components/ui/AuthModal';
import type { SavedTransitStop } from '@/lib/transit/saved-transit';
import { stopLabel } from '@/lib/transit/metro-favorites';
import { keepGuestDirection } from './useStopDirection';
import { useSavedTransit } from './useSavedTransit';

function StopLogin({ stop, onClose, onSave }: {
  stop: SavedTransitStop;
  onClose: () => void;
  onSave: (accountId?: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} aria-label="Durağı favorilere ekle"
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-transparent"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
      <AuthModal isOpen onClose={onClose} stopFavorite={{
        label: stopLabel(stop),
        onSignedIn: onSave,
        onSaveOnDevice: () => onSave(),
      }} />
    </dialog>,
    document.body,
  );
}

export function useStopFavorites(enabled: boolean, onRemoved?: () => void, onSaved?: (stop: SavedTransitStop) => void) {
  const { saved, ready, isAccount, isSaving, addStop, removeStop, error, retry } = useSavedTransit(enabled);
  const [pending, setPending] = useState<SavedTransitStop | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const errorId = useId();

  function close() {
    setPending(null);
    const button = trigger.current;
    requestAnimationFrame(() => button?.focus({ preventScroll: true }));
  }

  async function change(stop: SavedTransitStop, remove: boolean, accountId?: number) {
    setBusy(true);
    setFailed(null);
    const ok = remove ? await removeStop(stop.id) : await addStop(stop, accountId);
    setBusy(false);
    if (!ok) setFailed(stop.id);
    else if (remove) onRemoved?.();
    else {
      if (accountId && stop.stopCode) keepGuestDirection(stop.stopCode, accountId);
      onSaved?.(stop);
    }
  }

  function star(stop: SavedTransitStop, bordered = false) {
    const selected = saved.stops.some(({ id }) => id === stop.id);
    const prompt = !isAccount && !selected;
    const label = stopLabel(stop);
    return (
      <>
        <button type="button" aria-label={`Favori durak ${label}`} aria-pressed={selected}
          aria-haspopup={prompt ? 'dialog' : undefined}
          aria-describedby={!error && failed === stop.id ? errorId : undefined}
          title={selected ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          disabled={!ready || isSaving || busy}
          onClick={event => {
            if (prompt) {
              trigger.current = event.currentTarget;
              setFailed(null);
              setPending(stop);
            } else void change(stop, selected);
          }}
          className={`grid size-11 shrink-0 place-items-center text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50 ${bordered ? 'rounded-xl border border-gray-200' : 'rounded-lg'}`}>
          <Star aria-hidden="true" className={`size-5 ${selected ? 'fill-amber-400 text-amber-700' : ''}`} />
        </button>
        {selected && <StopAlertButton stop={stop} />}
      </>
    );
  }

  const feedback = (
    <>
      {failed && !error && <p id={errorId} role="alert" className="mt-2 text-sm text-red-800">Favori kaydı güncellenemedi. Tekrar deneyin.</p>}
      {enabled && error && (
        <p role="status" className="mt-2 text-sm text-red-800">
          {error}{' '}
          <button type="button" onClick={retry} className="font-semibold underline underline-offset-4">Tekrar dene</button>
        </p>
      )}
      {pending && <StopLogin stop={pending} onClose={close} onSave={accountId => {
        close();
        if (accountId === undefined && isAccount) {
          setFailed(pending.id);
          return;
        }
        void change(pending, false, accountId);
      }} />}
    </>
  );
  return { star, feedback, saved, ready, error, isAccount };
}
