'use client';

import { useQuery } from '@tanstack/react-query';
import { Bell, BusFront, Check, ChevronDown, Plus, Search, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { fetchIett19vPatterns } from '@/components/bus/useIett19vPatterns';
import StopAlertButton, { openStopAlert } from '@/components/transit/StopAlertButton';
import TransitNearbyDepartures from '@/components/transit/TransitNearbyDepartures';
import { useSavedTransit } from '@/components/transit/useSavedTransit';
import { busChoices, type FavoriteBus } from '@/lib/transit/favorite-bus';
import { directionKey } from '@/lib/transit/stop-directions';
import type { IETTDurakDetay, IETTHat } from '@/types/iett';

const control = 'mt-1 block h-11 w-full min-w-0 truncate rounded-xl border border-slate-200 bg-white px-2 text-sm font-medium text-gray-800 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-60';
const action = 'inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-2 text-sm font-semibold text-brand-soft-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue';

async function iettList<T>(path: string, signal: AbortSignal): Promise<T[]> {
  const response = await fetch('/api/iett/' + path, { signal });
  if (!response.ok) throw new Error('Hat verisi alınamadı.');
  const rows = await response.json();
  if (!Array.isArray(rows) || !rows.length) throw new Error('Hat verisi bulunamadı.');
  return rows;
}

async function loadStops(code: string, signal: AbortSignal) {
  if (code === '19V' || code === '19V-1') {
    const variants = await fetchIett19vPatterns({ signal });
    if (!variants.length) throw new Error('Hat doğrulanamadı.');
    return busChoices(code, variants.filter(row => row.displayCode === code).flatMap(row => row.stops));
  }
  return busChoices(code, await iettList<IETTDurakDetay>('durak-detay?hatKodu=' + encodeURIComponent(code), signal));
}

function AddBus({ buses, isAccount, onSave }: {
  buses: FavoriteBus[]; isAccount: boolean; onSave: (bus: FavoriteBus, notify: boolean) => Promise<boolean>;
}) {
  const [search, setSearch] = useState('');
  const [code, setCode] = useState('');
  const [direction, setDirection] = useState('');
  const [stopId, setStopId] = useState('');
  const [notify, setNotify] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const lines = useQuery({
    queryKey: ['home-favorite-bus-lines'],
    queryFn: async ({ signal }) => {
      const rows = await iettList<IETTHat>('hatlar', signal);
      const list = rows.map(row => ({ code: row.SHATKODU, name: row.SHATADI }));
      if (list.some(row => row.code === '19V') && !list.some(row => row.code === '19V-1')) {
        list.push({ code: '19V-1', name: 'Şehit Prof. Dr. İlhan Varank Hastanesi' });
      }
      return list.sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true }));
    },
    retry: 1, staleTime: 15 * 60_000,
  });
  const route = useQuery({
    queryKey: ['home-favorite-bus-stops', code],
    queryFn: ({ signal }) => loadStops(code, signal),
    enabled: !!code, retry: 1, staleTime: 15 * 60_000,
  });
  const term = directionKey(search);
  const results = term && !code ? (lines.data ?? []).filter(row =>
    directionKey(row.code).includes(term) || directionKey(row.name).includes(term))
    .sort((a, b) => Number(directionKey(b.code) === term) - Number(directionKey(a.code) === term)).slice(0, 15) : [];
  const choices = route.data ?? [];
  const directions = [...new Set(choices.map(bus => bus.direction))];
  const stops = choices.filter(bus => bus.direction === direction);
  const selected = stops.find(bus => bus.id === stopId);
  const exists = buses.some(bus => bus.id === stopId);

  function chooseLine(value: string) {
    setCode(value);
    setDirection('');
    setStopId('');
    setFailed(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!selected || busy || exists) return;
    setBusy(true);
    setFailed(!await onSave(selected, notify));
    setBusy(false);
  }

  return (
    <form className="mt-3" onSubmit={save}>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm font-semibold md:grid-cols-3">
        <div className="min-w-0">
          <label className="block">Otobüs hattı
            <span className="relative block">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-3.5 size-4 text-gray-500" />
              <input type="search" autoComplete="off" className={control + ' pl-9'} placeholder="Hat kodu veya adı ara"
                value={search} maxLength={80} required onChange={event => { setSearch(event.target.value); chooseLine(''); }} />
            </span>
          </label>
          {lines.isError ? <p role="alert">Hatlar alınamadı. <button type="button" className={action} onClick={() => void lines.refetch()}>Tekrar dene</button></p>
            : !code && term && (lines.isPending ? <p role="status">Hatlar yükleniyor…</p>
              : !results.length ? <p role="status" className="py-2 text-xs text-gray-600">İETT hattı bulunamadı.</p>
              : <ul aria-label="Otobüs hatları" className="mt-1 max-h-52 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-100">
                {results.map(row => <li key={row.code}>
                  <button type="button" className="flex min-h-11 w-full items-center gap-2 p-2 text-left hover:bg-blue-50"
                    onClick={() => { setSearch(row.code); chooseLine(row.code); }}>
                    <strong className="rounded-md bg-blue-50 px-2 py-1">{row.code}</strong>
                    <span className="text-xs font-medium text-gray-700">{row.name}</span>
                  </button>
                </li>)}
              </ul>)}
        </div>
        <label className="block min-w-0">Yön
          <select required className={control} value={direction} disabled={!directions.length}
            onChange={event => { setDirection(event.target.value); setStopId(''); setFailed(false); }}>
            <option value="">{code && route.isPending ? 'Yönler yükleniyor…' : 'Yön seç'}</option>
            {directions.map(name => <option value={name} key={name}>{name} yönü</option>)}
          </select>
        </label>
        <label className="block min-w-0">Biniş durağı
          <select required className={control} value={stopId} disabled={!direction}
            onChange={event => { setStopId(event.target.value); setFailed(false); }}>
            <option value="">Durak seç</option>
            {stops.map(bus => <option key={bus.id} value={bus.id}>{bus.name} · {bus.stopCode}</option>)}
          </select>
        </label>
        {code && (route.isError || (route.isSuccess && !directions.length)) && <p role="alert" className="text-red-800 md:col-span-3">
          Bu hat için yön ve durak bilgileri alınamadı.
          <button type="button" className={action} onClick={() => void route.refetch()}>Tekrar dene</button>
        </p>}
        <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-5 accent-brand-dark-blue" checked={notify} onChange={event => setNotify(event.target.checked)} />
            <Bell className="size-4" aria-hidden /> Yaklaşınca bildirim al
          </label>
          <button type="submit" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-dark-blue px-4 text-white disabled:opacity-50 sm:w-auto"
            disabled={!selected || exists || busy}>
            <Check className="size-4" aria-hidden />
            {busy ? 'Kaydediliyor…' : exists ? 'Zaten kayıtlı' : notify ? 'Kaydet ve bildirim ayarla' : 'Favoriye ekle'}
          </button>
          <p className="w-full text-xs font-normal leading-5 text-gray-600">
            {isAccount ? 'Favorin hesabına kaydedilir.' : 'Favorin bu cihazda saklanır.'}
            {notify && (isAccount ? ' Günleri ve saat aralığını sonraki adımda seçebilirsin.' : ' Bildirim için giriş yapıp gün ve saat seçmen gerekir.')}
          </p>
        </div>
        {failed && <p role="alert" className="text-red-800 md:col-span-3">Otobüs kaydedilemedi. Tekrar dene.</p>}
      </fieldset>
    </form>
  );
}

export default function HomeFavoriteBus() {
  const { buses, ready, error, retry, isAccount, isSaving, addStop, removeStop } = useSavedTransit();
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState('');
  const [failed, setFailed] = useState(false);

  async function save(bus: FavoriteBus, notify: boolean) {
    if (!await addStop(bus)) return false;
    setAdding(false);
    setExpanded(bus.id);
    setFailed(false);
    if (notify) openStopAlert(bus);
    return true;
  }

  return (
    <section aria-labelledby="favorite-bus-title" className="min-w-0 rounded-2xl border border-gray-100 bg-white px-3 py-2 text-brand-dark-blue shadow-sm sm:px-4">
      <div className="flex items-center justify-between gap-1">
        <h2 id="favorite-bus-title" className="flex items-center gap-2 text-base font-bold sm:text-lg">
          <BusFront aria-hidden className="size-5 text-brand-soft-blue" /> Favori Otobüsüm
        </h2>
        <button className={action} disabled={!ready || isSaving} aria-expanded={adding}
          onClick={() => { setAdding(!adding); setExpanded(''); setFailed(false); }}>
          {adding ? <><X aria-hidden className="size-4" /> Vazgeç</> : <><Plus aria-hidden className="size-4" /> Ekle</>}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-800">{error}<button className={action} onClick={retry}>Tekrar dene</button></p>}
      {adding && ready && <AddBus buses={buses} isAccount={isAccount} onSave={save} />}
      {failed && <p role="alert" className="text-sm text-red-800">Favori kaldırılamadı. Tekrar dene.</p>}
      {!adding && buses.map(bus => (
        <div className="border-t border-slate-100 py-1" key={bus.id}>
          <div className="flex items-center gap-1">
            <button type="button" className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl py-1 text-left hover:bg-blue-50"
              aria-expanded={expanded === bus.id} onClick={() => setExpanded(expanded === bus.id ? '' : bus.id)}>
              <strong className="rounded-lg bg-blue-50 px-2 py-2 text-sm">{bus.lineCode}</strong>
              <span className="min-w-0 flex-1 text-sm font-semibold wrap-break-word">
                {bus.direction} yönü
                <span className="block text-xs font-normal text-gray-600">{bus.name} · {bus.stopCode}</span>
              </span>
              <ChevronDown aria-hidden className={'size-4 shrink-0 ' + (expanded === bus.id ? 'rotate-180' : '')} />
            </button>
            <StopAlertButton stop={bus} />
            <button className="grid size-10 shrink-0 place-items-center rounded-xl text-gray-500 hover:bg-red-50 hover:text-red-700" type="button"
              title="Favoriden çıkar" disabled={isSaving} aria-label={bus.lineCode + ' ' + bus.direction + ' yönü ' + bus.name + ' favorisini kaldır'}
              onClick={async () => setFailed(!await removeStop(bus.id))}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          </div>
          {expanded === bus.id && <TransitNearbyDepartures exactStopCode={bus.stopCode} stopName={bus.name} bus={bus} />}
        </div>
      ))}
    </section>
  );
}
