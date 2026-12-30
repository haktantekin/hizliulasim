'use client';

import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, X } from 'lucide-react';
import ContactForm from '@/components/ui/ContactForm';

function showDialog(dialog: HTMLDialogElement | null) {
  if (dialog && !dialog.open) dialog.showModal();
}

// Keep the form outside the WebGL surface and filter styles. The native
// dialog keeps focus inside and restores it to the link on dismissal.
export default function MapFeedback() {
  const [open, setOpen] = useState(false);
  const title = useId();
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="hu-map-report flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-50 px-2 py-2 text-sm text-brand-dark-blue hover:bg-blue-100 focus-visible:outline-2"
        onClick={() => setOpen(true)}
      >
        <MessageCircle size={17} aria-hidden className="shrink-0" />
        <span>Haritada sorun mu yaşıyorsun? <strong className="whitespace-nowrap underline underline-offset-2">Bize bildir</strong></span>
      </button>
      {open && createPortal(
        <dialog
          ref={showDialog}
          aria-labelledby={title}
          className="pointer-events-auto fixed inset-0 m-auto max-h-[min(90dvh,45rem)] w-[min(27rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-2xl border-0 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
          onClose={() => setOpen(false)}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) e.currentTarget.close();
          }}
        >
          <div className="relative">
            <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2 text-brand-dark-blue">
              <MessageCircle size={20} aria-hidden />
              <h2 id={title} className="flex-1 text-lg font-bold">Harita sorunu bildir</h2>
              <button type="button" aria-label="Formu kapat" className="grid size-11 place-items-center rounded-full hover:bg-blue-50"
                onClick={(e) => e.currentTarget.closest('dialog')?.close()}>
                <X size={21} aria-hidden />
              </button>
            </div>
            <div className="space-y-4 p-4 sm:p-5">
              <p className="text-sm leading-5 text-slate-600">
                Sorunu hangi adımda yaşadığını yaz. Telefon modelini veya hat numarasını da ekleyebilirsin.
              </p>
              <ContactForm variant="map" />
            </div>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
