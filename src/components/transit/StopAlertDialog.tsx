'use client';

import { BellRing, CalendarDays, Check, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AuthModal from '@/components/ui/AuthModal';
import type { SavedTransitStop } from '@/lib/transit/saved-transit';
import { readFavoriteBus } from '@/lib/transit/favorite-bus';
import { alertMinutes, dayLabels, defaultDays, ruleFavoriteId, validStopRule, type StopRule, type AlertMinutes } from '@/lib/transit/stop-alerts';
import { canPush, currentPush, enablePush, loadLocal, requestAlerts, writeLocal } from '@/lib/transit/stop-alert-device';
import { useSavedTransit } from './useSavedTransit';

type Settings = {
  lines: { code: string; name: string }[];
  rules: StopRule[];
  publicKey: string | null;
};
type Delivery = 'push' | 'local';
type SavedRule = StopRule & { delivery: Delivery };

const shortDays = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const field = 'mt-1.5 block h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm font-medium text-gray-800 focus:border-blue-500';
const primary = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-dark-blue px-3 py-3 text-sm font-bold text-white disabled:opacity-50';

function localRules(uid: number, favoriteId: string): SavedRule[] {
  return loadLocal(uid).filter(item => ruleFavoriteId(item.rule) === favoriteId).map(item => ({ ...item.rule, delivery: 'local' }));
}

function displayError(error: unknown) {
  return error instanceof Error && !(error instanceof DOMException) && !(error instanceof TypeError)
    ? error.message : 'Bildirim servisine ulaşılamadı. Tekrar dene veya yalnızca açık ekranda uyarı al.';
}

function AlertForm({ stop, uid }: { stop: SavedTransitStop; uid: number }) {
  const stopCode = stop.stopCode!;
  const favoriteId = stop.id;
  const bus = readFavoriteBus(stop);
  const fixedLine = bus?.lineCode;
  const [days, setDays] = useState<number[]>(defaultDays);
  const [settings, setSettings] = useState<Settings>();
  const [rules, setRules] = useState<SavedRule[]>([]);
  const [code, setCode] = useState('');
  const [minutes, setMinutes] = useState<AlertMinutes>(10);
  const [repeatStop, setRepeat] = useState(false);
  const repeat = !!fixedLine || repeatStop;
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('09:00');
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const selected = rules.find(r => r.lineCode === code);
  const supportsPush = !!settings?.publicKey && canPush();
  const foreground = !supportsPush || local;

  function select(line: string, current: SavedRule[]) {
    const existing = current.find(rule => rule.lineCode === line);
    setCode(line);
    setMinutes(existing?.minutes ?? 10);
    setRepeat(!!existing?.weekdays);
    setDays(existing?.weekdays?.days ?? defaultDays);
    setStart(existing?.weekdays?.start ?? '07:00');
    setEnd(existing?.weekdays?.end ?? '09:00');
    setLocal(existing?.delivery === 'local');
    setSuccess('');
    setError('');
  }

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const subscription = await currentPush().catch(() => null);
      const result = await requestAlerts<Settings>(uid, stopCode, { action: 'list', endpoint: subscription?.endpoint });
      if (cancelled) return;
      const current: SavedRule[] = [
        ...result.rules.filter(rule => ruleFavoriteId(rule) === favoriteId).map(rule => ({ ...rule, delivery: 'push' as const })), ...localRules(uid, favoriteId),
      ];
      for (const entry of current) {
        if (!result.lines.some(line => line.code === entry.lineCode)) {
          result.lines.push({ code: entry.lineCode, name: 'Kayıtlı hat' });
        }
      }
      setSettings(result);
      setRules(current);
      select(fixedLine ?? current[0]?.lineCode ?? result.lines[0]?.code ?? '', current);
    }
    void init().catch(err => { if (!cancelled) setError(displayError(err)); });
    return () => { cancelled = true; };
  }, [uid, stopCode, retry, fixedLine, favoriteId]);

  async function change(remove?: SavedRule) {
    const rule: StopRule = { stopCode, lineCode: code, minutes, direction: bus?.direction,
      weekdays: repeat ? { start, end, days } : null };
    if (!remove && !validStopRule(rule)) return;
    setBusy(true);
    setError('');
    setSuccess('');
    const line = remove?.lineCode ?? code;
    const deviceOnly = remove ? remove.delivery === 'local' : foreground;
    try {
      let current: SavedRule[];
      if (deviceOnly) {
        const next = loadLocal(uid).filter(row => ruleFavoriteId(row.rule) !== favoriteId || row.rule.lineCode !== line);
        if (!remove) next.push({ rule, name: stop.name, expires: repeat ? 0 : Date.now() + 86400000, tracks: [] });
        writeLocal(uid, next);
        current = [...rules.filter(r => r.delivery === 'push'), ...localRules(uid, favoriteId)];
      } else {
        const subscription = remove ? await currentPush() : await enablePush(settings!.publicKey!);
        if (!subscription) throw new Error('Bu cihazın bildirim kaydı bulunamadı.');
        const result = await requestAlerts<{ rules: StopRule[] }>(uid, stopCode,
          remove ? { action: 'remove', lineCode: line, direction: remove.direction, endpoint: subscription.endpoint }
            : { action: 'save', rule, subscription: subscription.toJSON() });
        current = [...result.rules.filter(rule => ruleFavoriteId(rule) === favoriteId).map(r => ({ ...r, delivery: 'push' as const })), ...localRules(uid, favoriteId)];
      }
      setRules(current);
      if (remove && line === code) select(fixedLine ?? settings?.lines[0]?.code ?? '', current);
      setSuccess(line + (remove ? ' bildirimi silindi.' : deviceOnly ? ' için ekran açıkken uyarı kuruldu.' : ' bildirimi kaydedildi.'));
    } catch (err) {
      setError(displayError(err));
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return error ? (
    <div role="alert" className="py-4 text-sm text-red-800">{error}
      <button type="button" className="ml-2 underline" onClick={() => { setError(''); setRetry(n => n + 1); }}>Tekrar dene</button>
    </div>
  ) : <p role="status" className="py-5 text-sm text-gray-600">Duraktan geçen hatlar yükleniyor…</p>;

  const validDays = !repeat || days.length > 0;
  const validTime = !repeat || (!!start && !!end && start < end);
  const hasLine = settings.lines.some(line => line.code === code);
  return (
    <div className="space-y-4 pt-4 text-sm text-brand-dark-blue">
      {settings.lines.length ? (
        <form onSubmit={e => { e.preventDefault(); void change(); }}>
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            {bus ? <div className="rounded-xl bg-blue-50 p-3 font-semibold">
              {bus.lineCode} · {bus.direction} yönü
              {!hasLine && <p role="alert" className="text-xs text-red-800">Hat bu duraktan geçmiyor.</p>}
            </div> : <label className="block font-semibold">Otobüs hattı
              <select value={code} className={field} onChange={e => select(e.target.value, rules)}>
                {!hasLine && <option value={code}>{code} · Bu duraktan geçmiyor</option>}
                {settings.lines.map(line => <option key={line.code} value={line.code}>{line.code} · {line.name}</option>)}
              </select>
            </label>}
            <fieldset>
              <legend className="mb-2 font-semibold">Kaç dakika kala?</legend>
              <div className="grid grid-cols-3 gap-2">
                {alertMinutes.map(n => (
                  <label key={n} className="cursor-pointer">
                    <input type="radio" name="minutes" value={n} checked={n === minutes} onChange={() => setMinutes(n)} className="peer sr-only" />
                    <span className="flex h-11 items-center justify-center gap-1 rounded-xl border border-gray-200 font-semibold peer-checked:border-brand-dark-blue peer-checked:bg-blue-50 peer-focus-visible:outline-2">
                      {n === minutes && <Check className="size-4" aria-hidden />}{n} dk
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="rounded-xl bg-gray-50 p-3">
              {bus ? <p className="font-semibold">Bildirim günleri</p> : <label className="flex min-h-8 cursor-pointer items-center gap-2 font-semibold">
                <CalendarDays aria-hidden className="size-5" /> Seçtiğim günlerde tekrarla
                <input type="checkbox" checked={repeat} onChange={e => setRepeat(e.target.checked)}
                  className="ml-auto h-5 w-5 accent-brand-dark-blue" />
              </label>}
              {repeat && (
                <>
                <fieldset className="mt-2 grid grid-cols-4 gap-1">
                  <legend className="sr-only">Bildirim günleri</legend>
                  {dayLabels.map((label, i) => {
                    const day = i + 1;
                    return <label key={day} className="cursor-pointer">
                      <input type="checkbox" className="peer sr-only" aria-label={label} checked={days.includes(day)}
                        onChange={e => setDays(e.target.checked ? [...days, day].sort() : days.filter(d => d !== day))} />
                      <span className="flex min-h-10 items-center justify-center rounded-lg border border-gray-200 bg-white text-xs font-semibold peer-checked:border-brand-dark-blue peer-checked:bg-brand-dark-blue peer-checked:text-white peer-focus-visible:outline-2">
                        {shortDays[i]}
                      </span>
                    </label>;
                  })}
                  <button type="button" className="rounded-lg text-xs font-semibold underline" onClick={() => setDays(days.length === 7 ? [] : [1, 2, 3, 4, 5, 6, 7])}>
                    {days.length === 7 ? 'Temizle' : 'Tümü'}
                  </button>
                </fieldset>
                {!validDays && <p role="alert" className="mt-2 text-xs text-red-800">En az bir gün seç.</p>}
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs font-semibold">
                  <label className="min-w-0">Başlangıç<input type="time" required value={start} className={field} onChange={e => setStart(e.target.value)} /></label>
                  <label className="min-w-0">Bitiş<input type="time" required value={end} className={field} onChange={e => setEnd(e.target.value)} /></label>
                </div>
                </>
              )}
              {!validTime && <p role="alert" className="mt-2 text-xs text-red-800">Bitiş saati başlangıçtan sonra olmalı.</p>}
              <p className="mt-2 text-xs leading-5 text-gray-600">{repeat
                ? 'Seçtiğin günlerde, İstanbul saatine göre bu aralıkta yaklaşan her araç için uyarı alırsın.'
                : 'Sıradaki otobüs için bir kez uyarı alırsın. Bu bildirim 24 saat geçerlidir.'}</p>
            </div>
            {supportsPush && !selected && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" className="size-4 accent-brand-dark-blue" checked={local} onChange={e => setLocal(e.target.checked)} />
                Yalnızca ekran açıkken uyar
              </label>
            )}
            <p className="text-xs leading-5 text-gray-600">
              {foreground ? 'Uyarıyı görmek için bu cihazda Hızlı Ulaşım ekranı açık olmalı. ' : 'Bildirimler bu cihazdaki tarayıcıya gelir. '}
              İETT canlı tahmini yoksa uyarı gönderilmez.
            </p>
            <button type="submit" className={primary} disabled={busy || !validTime || !validDays || !hasLine}>
              <BellRing aria-hidden className="size-4" />{busy ? 'Kaydediliyor…' : selected ? 'Bildirimi güncelle' : 'Bildirim kur'}
            </button>
          </fieldset>
        </form>
      ) : <p>Bu durak için hat bilgisi bulunamadı.</p>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {success && <p role="status" className="font-semibold text-green-800">{success}</p>}
      {rules.length > 0 && (
        <section className="border-t border-gray-200 pt-3">
          <h3 className="mb-1 font-semibold">Bu duraktaki bildirimlerin</h3>
          {rules.map(row => (
            <div className="flex items-center gap-1" key={row.lineCode}>
              <button type="button" disabled={busy} onClick={() => select(row.lineCode, rules)} className="flex-1 py-2 text-left">
                <strong>{row.lineCode} · {row.minutes} dk</strong>
                <span className="block text-xs text-gray-600">{row.weekdays ? (row.weekdays.days ?? defaultDays).map(day => shortDays[day - 1]).join(', ') + ' ' + row.weekdays.start + '–' + row.weekdays.end : 'Bir kez'}
                  {row.delivery === 'local' ? ' · Ekran açıkken' : ''}</span>
              </button>
              <button type="button" disabled={busy} onClick={() => void change(row)} aria-label={row.lineCode + ' bildirimini sil'}
                className="grid size-11 place-items-center rounded-lg text-gray-600 hover:bg-red-50 hover:text-red-800"><Trash2 className="size-4" /></button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export default function StopAlertDialog({ stop, uid, close }: {
  stop: SavedTransitStop; uid?: number; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { addStop } = useSavedTransit(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function signedIn(id: number) {
    setSaving(true);
    setFailed(!await addStop(stop, id));
    setSaving(false);
  }
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    function onArrival(event: Event) {
      if ((event as CustomEvent<string[]>).detail.includes(stop.stopCode!)) close();
    }
    window.addEventListener('hu-stop-alert-fired', onArrival);
    return () => {
      dialog.close();
      window.removeEventListener('hu-stop-alert-fired', onArrival);
    };
  }, [close, stop.stopCode]);
  return createPortal(
    <dialog ref={ref} aria-label="Otobüs yaklaşma bildirimi" onCancel={e => { e.preventDefault(); close(); }}
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      className={uid ? 'fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto overscroll-contain rounded-3xl border-0 bg-white p-5 text-brand-dark-blue shadow-xl backdrop:bg-slate-950/50'
        : 'fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-transparent'}>
      {!uid ? (
        <AuthModal isOpen onClose={close} stopFavorite={{ label: stop.name + ' · ' + (readFavoriteBus(stop)?.lineCode ?? 'Yaklaşma bildirimi'), onSignedIn: signedIn }} />
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50"><BellRing className="size-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold leading-tight">Yaklaşma bildirimi</h2>
              <p className="mt-1 text-xs text-gray-600">{stop.name} · {stop.stopCode}</p>
            </div>
            <button type="button" className="grid size-10 place-items-center rounded-xl hover:bg-gray-100" aria-label="Kapat" onClick={close}><X className="size-5" /></button>
          </div>
          {saving ? <p role="status">Durak kaydediliyor…</p> : failed
            ? <p role="alert">Durak kaydedilemedi. <button type="button" onClick={() => signedIn(uid)} className="underline">Tekrar dene</button></p>
            : <AlertForm key={uid} stop={stop} uid={uid} />}
        </>
      )}
    </dialog>, document.body,
  );
}
