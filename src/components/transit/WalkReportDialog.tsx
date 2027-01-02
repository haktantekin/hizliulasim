'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, CircleCheck, MapPin, X } from 'lucide-react';
import type { WalkWarning } from '@/lib/transit/walk-access';
import { mobilityLabels, type Mobility, type SidewalkGap } from '@/lib/transit/mobility';
import { maxReportNote, rampOptions, sidewalkOptions, type WalkReport } from '@/lib/transit/walk-report';

function showDialog(node: HTMLDialogElement | null) {
  if (node && !node.open) node.showModal();
}

function Options<T extends string>({ title, name, options, value, onChange }: {
  title: string;
  name: string;
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold text-brand-dark-blue">{title}</legend>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(options) as T[]).map(key => (
          <label key={key} className="cursor-pointer">
            <input type="radio" className="peer sr-only" name={name} value={key}
              checked={value === key} onChange={() => onChange(key)} />
            <span className="flex min-h-11 items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm font-medium text-brand-dark-blue peer-checked:border-brand-soft-blue peer-checked:bg-brand-light-blue/40 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
              <span className={`grid size-4 shrink-0 place-items-center rounded-full border ${value === key ? 'border-brand-soft-blue bg-brand-soft-blue text-white' : 'border-gray-300'}`}>
                {value === key && <Check size={12} strokeWidth={3} aria-hidden />}
              </span>
              {options[key]}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function WalkReportDialog({ item, gap, profile, onClose }: {
  item: WalkWarning;
  gap: SidewalkGap;
  profile: Mobility;
  onClose: () => void;
}) {
  const title = useId();
  const [sidewalk, setSidewalk] = useState<WalkReport['sidewalk']>('unknown');
  const [ramp, setRamp] = useState<WalkReport['ramp']>('unknown');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'failed' | 'saved'>('idle');
  const attempt = useRef<string | null>(null);
  const saving = state === 'saving';
  const ready = sidewalk !== 'unknown' || ramp !== 'unknown';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || saving) return;
    setState('saving');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const id = attempt.current ??= crypto.randomUUID();
      const report: WalkReport = {
        id, street: gap.street, profile, sidewalk, ramp, note: note.trim(),
        coordinate: [Number(item.coordinate[0].toFixed(6)), Number(item.coordinate[1].toFixed(6))],
      };
      const response = await fetch('/api/transit/walk-reports', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
        body: JSON.stringify(report), signal: controller.signal,
      });
      if (!response.ok || (await response.json()).saved !== true) throw Error('Report not saved');
      setState('saved');
    } catch {
      setState('failed');
    } finally {
      clearTimeout(timeout);
    }
  }

  return createPortal(
    <dialog ref={showDialog} aria-labelledby={title} onClose={onClose}
      className="pointer-events-auto fixed inset-0 m-auto max-h-[90dvh] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-2xl border-0 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
      onKeyDown={e => e.stopPropagation()}
      onCancel={e => { if (saving) e.preventDefault(); }}
      onClick={e => {
        e.stopPropagation();
        if (!saving && e.target === e.currentTarget) e.currentTarget.close();
      }}>
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-white py-2 pr-2 pl-4 text-brand-dark-blue">
        <h2 id={title} className="flex-1 text-lg font-bold">Kaldırım ve rampa bildir</h2>
        <button type="button" aria-label="Formu kapat" disabled={saving}
          className="grid size-11 place-items-center rounded-full hover:bg-blue-50"
          onClick={e => e.currentTarget.closest('dialog')?.close()}>
          <X size={21} aria-hidden />
        </button>
      </div>
      {state === 'saved' ? (
        <div className="grid justify-items-center gap-3 p-5 text-center">
          <CircleCheck size={36} className="text-emerald-700" aria-hidden />
          <div role="status">
            <p className="font-bold text-brand-dark-blue">Bildirimin kaydedildi</p>
            <p className="mt-1 wrap-anywhere text-sm text-slate-600">{gap.street} için bildirimin inceleme bekliyor. Doğrulanana kadar rota değişmeyecek.</p>
          </div>
          <button type="button" className="min-h-11 w-full rounded-xl bg-brand-soft-blue font-bold text-white"
            onClick={e => e.currentTarget.closest('dialog')?.close()}>Haritaya dön</button>
        </div>
      ) : (
        <form className="grid gap-4 p-4" onSubmit={submit} onChange={() => {
          attempt.current = null;
          if (state === 'failed') setState('idle');
        }}>
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
            <MapPin aria-hidden size={18} className="mt-0.5 shrink-0" />
            <div className="min-w-0 text-xs">
              <p className="wrap-anywhere text-sm font-bold">{gap.street}</p>
              <p className="mt-0.5">{mobilityLabels[profile]} · {gap.meters} m uzunluğunda bölüm</p>
              <p className="mt-0.5">Yürüyüşün başından {Math.round((item.meters + (item.endMeters ?? item.meters)) / 2)} m ileride</p>
              <p className="mt-1.5">Sadece soru işaretinin olduğu noktayı değerlendir.</p>
            </div>
          </div>
          <fieldset disabled={saving} className="grid min-w-0 gap-4">
            <Options name="sidewalk" title="Kaldırım var mı?" options={sidewalkOptions} value={sidewalk} onChange={setSidewalk} />
            <Options name="ramp" title="Kaldırım rampası var mı?" options={rampOptions} value={ramp} onChange={setRamp} />
            <label className="grid gap-1.5 text-sm font-bold text-brand-dark-blue">
              <span>Not <span className="font-normal text-slate-600">(isteğe bağlı)</span></span>
              <textarea rows={2} maxLength={maxReportNote} value={note} onChange={e => setNote(e.target.value)}
                placeholder="Örn. Park girişindeki rampanın önü kapalı."
                className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2 text-base font-normal focus-visible:outline-brand-soft-blue sm:text-sm" />
            </label>
          </fieldset>
          <div className="grid gap-2">
            <p className="text-xs leading-relaxed text-slate-600">{!ready && 'En az bir bilgi seç. '}İşaretli nokta ve yanıtların inceleme için kaydedilir. Kişisel bilgi yazma.</p>
            {state === 'failed' && <p role="alert" className="text-sm text-red-700">Bildirim kaydedilemedi. Seçimlerini koruduk.</p>}
            <button type="submit" disabled={!ready || saving} aria-busy={saving}
              className="min-h-11 rounded-xl bg-brand-soft-blue text-sm font-bold text-white hover:bg-brand-dark-blue disabled:opacity-50">
              {saving ? 'Kaydediliyor…' : state === 'failed' ? 'Tekrar dene' : 'Bildirimi gönder'}
            </button>
          </div>
        </form>
      )}
    </dialog>, document.body,
  );
}
