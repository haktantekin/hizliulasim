'use client';

import { useEffect, useId, useRef, useState, type Dispatch } from 'react';
import { LocateFixed } from 'lucide-react';
import type { PlannerAction } from '@/lib/transit/presentation';

type LocationPermission = PermissionState | 'unavailable';

async function getLocationPermission(): Promise<LocationPermission> {
  if (!navigator.geolocation) return 'unavailable';
  try {
    return (await navigator.permissions?.query({ name: 'geolocation' }))?.state ?? 'prompt';
  } catch {
    // Browsers without a geolocation permission query can still ask when the user clicks.
    return 'prompt';
  }
}

export default function TransitOriginLocationDialog({
  canLocate, dispatch,
}: {
  canLocate: boolean;
  dispatch: Dispatch<PlannerAction>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const asked = useRef(false);
  const title = useId();
  const description = useId();
  const [permission, setPermission] = useState<Exclude<LocationPermission, 'granted'> | null>(null);

  useEffect(() => {
    if (asked.current || !canLocate) return;
    let active = true;
    void getLocationPermission().then((status) => {
      if (!active) return;
      asked.current = true;
      if (status === 'granted') dispatch({ type: 'locate', role: 'origin' });
      else setPermission(status);
    });
    return () => { active = false; };
  }, [canLocate, dispatch]);

  useEffect(() => {
    const element = dialog.current;
    if (!element || !canLocate || permission === null) return;
    if (!element.open) element.showModal();
    return () => { if (element.open) element.close(); };
  }, [canLocate, permission]);

  function locate() {
    setPermission(null);
    dispatch({ type: 'locate', role: 'origin' });
  }

  const message = permission === 'denied'
    ? 'Konum izni kapalı. Tarayıcınızın bu siteye ait ayarlarından konumu açıp tekrar deneyebilir veya başlangıç noktasını elle seçebilirsiniz.'
    : permission === 'unavailable'
      ? 'Bu tarayıcı konumu paylaşamıyor. Başlangıç noktasını elle seçebilirsiniz.'
      : 'Bulunduğunuz yeri rotanın başlangıcı olarak seçmek için konumunuzu paylaşın. İsterseniz başlangıç noktasını elle seçebilirsiniz.';

  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      aria-describedby={description}
      onClose={() => setPermission(null)}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-gray-200 bg-white p-5 text-gray-900 shadow-2xl backdrop:bg-slate-950/40"
    >
      <h2 id={title} className="flex items-center gap-2 text-lg font-bold text-brand-dark-blue">
        <LocateFixed aria-hidden="true" className="size-5 shrink-0" />
        Konum izni
      </h2>
      <p id={description} className="mt-2 text-sm leading-relaxed text-gray-700">{message}</p>
      <form method="dialog" className="mt-4 flex flex-wrap justify-end gap-2">
        <button className="min-h-11 rounded-xl border border-gray-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
          Elle seç
        </button>
        {permission !== 'unavailable' && (
          <button
            type="button"
            onClick={locate}
            className="min-h-11 rounded-xl bg-brand-dark-blue px-3 text-sm font-semibold text-white hover:bg-brand-soft-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue"
          >
            {permission === 'denied' ? 'Tekrar dene' : 'Konumumu kullan'}
          </button>
        )}
      </form>
    </dialog>
  );
}
