'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import Link from 'next/link';
import Script from 'next/script';
import { googleAnalyticsId, googleAnalyticsSetup } from '@/lib/googleAnalytics';

const ANALYTICS_CONSENT_KEY = 'analytics_consent';
const LEGACY_CONSENT_KEY = 'cookie_consent';
const OPEN_PREFERENCES_EVENT = 'hizliulasim:open-cookie-preferences';
const CONSENT_BUTTON_CLASS = 'min-h-11 rounded-xl border border-brand-dark-blue px-3 py-2 text-sm font-semibold text-brand-dark-blue transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2';

type AnalyticsConsent = 'accepted' | 'rejected';

function readAnalyticsConsent(): AnalyticsConsent | null {
  try {
    const saved = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    if (saved === 'accepted' || saved === 'rejected') return saved;

    // Preserve earlier opt-outs. The old banner did not ask for analytics specifically.
    return window.localStorage.getItem(LEGACY_CONSENT_KEY) === 'rejected' ? 'rejected' : null;
  } catch {
    return null;
  }
}

function applyAnalyticsConsent(consent: AnalyticsConsent | null) {
  const granted = consent === 'accepted' ? 'granted' : 'denied';
  Object.assign(window, { [`ga-disable-${googleAnalyticsId}`]: granted === 'denied' });
  window.gtag?.('consent', 'update', { analytics_storage: granted });

  if (consent === 'rejected') {
    try {
      for (const name of ['_ga', `_ga_${googleAnalyticsId.slice(2)}`]) {
        const expired = `${name}=; Max-Age=0; Path=/`;
        document.cookie = expired;
        document.cookie = `${expired}; Domain=${window.location.hostname}`;
      }
    } catch {
      // Blocking cookies does not prevent Analytics from being disabled above.
    }
  }
}

export function CookiePreferencesButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT))}
      className="hover:text-brand-dark-blue"
    >
      Gizlilik seçenekleri
    </button>
  );
}

export default function CookieBanner() {
  const [consent, setConsent] = useState<AnalyticsConsent | null>();
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const shouldOpenDialog = preferencesOpen || (consent === null && !promptDismissed);

  useEffect(() => {
    function restoreConsent() {
      const saved = readAnalyticsConsent();
      applyAnalyticsConsent(saved);
      setConsent(saved);
    }

    function handleStorage(event: StorageEvent) {
      if (event.key === ANALYTICS_CONSENT_KEY || event.key === LEGACY_CONSENT_KEY || event.key === null) {
        restoreConsent();
      }
    }

    function openPreferences() {
      setPreferencesOpen(true);
    }

    restoreConsent();
    window.addEventListener('storage', handleStorage);
    window.addEventListener(OPEN_PREFERENCES_EVENT, openPreferences);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(OPEN_PREFERENCES_EVENT, openPreferences);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (shouldOpenDialog && !dialog.open) dialog.showModal();
    if (!shouldOpenDialog && dialog.open) dialog.close();
  }, [shouldOpenDialog]);

  function closePreferences() {
    setPromptDismissed(true);
    setPreferencesOpen(false);
  }

  function handleConsent(value: AnalyticsConsent) {
    try {
      window.localStorage.setItem(ANALYTICS_CONSENT_KEY, value);
      window.localStorage.removeItem(LEGACY_CONSENT_KEY);
    } catch {
      // The choice still applies to this page if browser storage is unavailable.
    }
    applyAnalyticsConsent(value);
    setConsent(value);
    closePreferences();
  }

  return (
    <>
      {process.env.NODE_ENV === 'production' && consent === 'accepted' && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}`}
            strategy="afterInteractive"
          />
          <Script id="ga-setup" strategy="afterInteractive">
            {googleAnalyticsSetup}
          </Script>
        </>
      )}
      <dialog
        ref={dialogRef}
        aria-labelledby="analytics-consent-title"
        aria-describedby="analytics-consent-description"
        onCancel={(event) => {
          event.preventDefault();
          closePreferences();
        }}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="analytics-consent-title" className="text-xl font-semibold text-brand-dark-blue">
            Çerez tercihleri
          </h2>
          <button
            type="button"
            aria-label="Çerez tercihlerini kapat"
            onClick={closePreferences}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <p id="analytics-consent-description" className="mt-2 text-sm leading-relaxed text-slate-700">
          Google Analytics ile ziyaretleri ve site kullanımını ölçmek için izin istiyoruz.
        </p>
        <Link
          href="/cerez-politikasi"
          onClick={closePreferences}
          className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-2"
        >
          Çerez Politikası
        </Link>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => handleConsent('rejected')} className={CONSENT_BUTTON_CLASS}>
            Reddet
          </button>
          <button type="button" onClick={() => handleConsent('accepted')} className={CONSENT_BUTTON_CLASS}>
            Kabul Et
          </button>
        </div>
      </dialog>
    </>
  );
}
