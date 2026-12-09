'use client';

import { Copy, Share2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { useTransitLiveJourneyShare } from './useTransitLiveJourneyShare';

export type JourneyShareControls = ReturnType<typeof useTransitLiveJourneyShare>;

const action = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-dark-blue hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-brand-soft-blue disabled:opacity-50';

export default function TransitLiveJourneyShareControls({ share }: { share: JourneyShareControls }) {
  const [feedback, setFeedback] = useState<{ url: string; message: string } | null>(null);
  const urlField = useRef<HTMLInputElement>(null);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ url, message: 'Bağlantı kopyalandı.' });
    } catch {
      urlField.current?.focus();
      urlField.current?.select();
      setFeedback({ url, message: 'Bağlantıyı seçili alandan kopyalayabilirsin.' });
    }
  }

  async function send(url: string) {
    if (!navigator.share) return copy(url);
    try {
      await navigator.share({ title: 'Canlı yolculuğum', url });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy(url);
    }
  }

  const canStart = share.phase === 'idle' || share.phase === 'starting';
  const link = share.phase === 'active' ? share.url : undefined;
  return (
    <div className="grid gap-2 rounded-lg border border-blue-100 bg-blue-50/50 p-2.5 text-brand-dark-blue">
      {canStart && (
        <>
          <p className="text-xs leading-snug">Bağlantıya sahip olan herkes bu ekran açıkken konumunu, bulunduğun hattı ve kalan rotanı görebilir.</p>
          <button type="button" disabled={share.phase === 'starting'} onClick={share.start} className={`${action} justify-self-start`}>
            {share.phase === 'starting' ? 'Bağlantı hazırlanıyor…' : 'Canlı paylaşımı başlat'}
          </button>
        </>
      )}
      {link && (
        <>
          <label className="grid gap-1 text-xs font-medium">
            Canlı yolculuk bağlantısı
            <input ref={urlField} readOnly value={link} onFocus={(event) => event.currentTarget.select()}
              className="min-w-0 rounded-lg border border-blue-100 bg-white px-2 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-brand-soft-blue" />
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => void send(link)} className={action}>
              <Share2 aria-hidden="true" className="size-3.5" /> Paylaş
            </button>
            <button type="button" onClick={() => void copy(link)} className={action}>
              <Copy aria-hidden="true" className="size-3.5" /> Kopyala
            </button>
            <button type="button" onClick={share.stop} className={action}>Paylaşımı durdur</button>
          </div>
        </>
      )}
      {share.phase === 'ending' && <p role="status" className="text-xs">Paylaşım kapatılıyor…</p>}
      {share.phase === 'end-error' && <button type="button" onClick={share.stop} className={`${action} justify-self-start`}>Kapatmayı yeniden dene</button>}
      {(share.message || (link && feedback?.url === link)) && (
        <p role="status" className="text-xs leading-snug">{share.message || feedback?.message}</p>
      )}
    </div>
  );
}
