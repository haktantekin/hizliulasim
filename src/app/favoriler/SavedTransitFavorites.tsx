import { metroCode, stopCaption, stopLabel } from '@/lib/transit/metro-favorites';
import { metroLinePath } from '@/lib/metroRoutes';
import StopAlertButton from '@/components/transit/StopAlertButton';
import { useState } from 'react';
import { Briefcase, BusFront, TrainFront, House, Navigation, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSavedTransit } from '@/components/transit/useSavedTransit';

const savedPlaces = [
  { key: 'home', label: 'Ev', icon: House },
  { key: 'work', label: 'İş', icon: Briefcase },
] as const;

const rowClass = 'flex min-w-0 items-center gap-3 rounded-xl bg-gray-50 px-3 py-2';
const removeClass = 'grid size-10 shrink-0 place-items-center rounded-lg text-gray-600 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50';

export default function SavedTransitFavorites() {
  const { saved, buses, ready, error, isAccount, isSaving, retry, setPlace, removeStop } = useSavedTransit();
  const [removalFailed, setRemovalFailed] = useState(false);

  async function remove(action: () => Promise<boolean>) {
    setRemovalFailed(false);
    setRemovalFailed(!await action());
  }

  if (error) {
    return (
      <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
        <p role="alert">{error}</p>
        <button type="button" onClick={retry} className="mt-1 min-h-10 font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
          Tekrar dene
        </button>
      </div>
    );
  }

  if (!isAccount || !ready) {
    return <p role="status" className="py-5 text-center text-sm text-gray-600">Kayıtlı yerler ve duraklar yükleniyor…</p>;
  }

  return (
    <div className="grid gap-5">
      {removalFailed && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-800">Kayıt kaldırılamadı. Tekrar deneyin.</p>}
      <section aria-label="Ev ve İş">
        <h2 className="mb-2 text-sm font-bold text-gray-800">Ev ve İş</h2>
        {saved.places.home || saved.places.work ? (
          <ul className="grid gap-2">
            {savedPlaces.map(({ key, label, icon: Icon }) => {
              const place = saved.places[key];
              if (!place) return null;
              return (
                <li key={key} className={rowClass}>
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-brand-soft-blue" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-800">{label}</p>
                    <p className="text-sm break-words text-gray-600">{place.name}</p>
                  </div>
                  <button type="button" aria-label={`${label} adresini kaldır`} disabled={isSaving}
                    onClick={() => void remove(() => setPlace(key, null))} className={removeClass}>
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-gray-600">Kayıtlı Ev veya İş adresi yok.</p>}
      </section>

      {buses.length > 0 && <section aria-label="Favori otobüsler">
        <h2 className="mb-2 text-sm font-bold text-gray-800">Favori otobüsler</h2>
        <ul className="grid gap-2">
          {buses.map(bus => (
            <li key={bus.id} className={rowClass}>
              <BusFront aria-hidden className="size-4 shrink-0 text-brand-soft-blue" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold wrap-break-word text-gray-800">{bus.lineCode} · {bus.direction} yönü</p>
                <p className="text-xs text-gray-600">{bus.name} · {bus.stopCode}</p>
              </div>
              <StopAlertButton stop={bus} />
              <button type="button" aria-label={bus.lineCode + ' ' + bus.direction + ' yönü ' + bus.name + ' favorisini kaldır'}
                disabled={isSaving} onClick={() => void remove(() => removeStop(bus.id))} className={removeClass}>
                <Trash2 aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>}

      <section aria-label="Favori duraklar">
        <h2 className="mb-2 text-sm font-bold text-gray-800">Favori duraklar</h2>
        {saved.stops.length ? (
          <ul className="grid gap-2">
            {saved.stops.map((stop) => {
              const code = metroCode(stop.id);
              const Icon = code ? TrainFront : BusFront;
              const caption = stopCaption(stop);
              return (
                <li key={stop.id} className={rowClass}>
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-brand-soft-blue" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold break-words text-gray-800">{stop.name}</p>
                    {code ? <Link href={metroLinePath(code)} className="text-xs text-brand-soft-blue underline">{caption}</Link>
                      : caption && <p className="text-xs text-gray-600">{caption}</p>}
                  </div>
                  <StopAlertButton stop={stop} />
                  <button type="button" aria-label={`${stopLabel(stop)} durağını kaldır`} disabled={isSaving}
                    onClick={() => void remove(() => removeStop(stop.id))} className={removeClass}>
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-gray-600">Kayıtlı durak yok.</p>}
      </section>

      <Link href="/yol-tarifi" prefetch={false} className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg text-sm font-semibold text-brand-soft-blue underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue">
        <Navigation aria-hidden="true" className="size-4" /> Yol Tarifi’ni aç
      </Link>
    </div>
  );
}
