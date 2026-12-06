'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { googleAnalyticsId, googleAnalyticsSetup } from '@/lib/googleAnalytics';

const ANALYTICS_CONSENT_KEY = 'analytics_consent';
const LEGACY_CONSENT_KEY = 'cookie_consent';
const OPEN_PREFERENCES_EVENT = 'hizliulasim:open-cookie-preferences';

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
  const panelRef = useRef<HTMLElement>(null);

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
    if (preferencesOpen) panelRef.current?.focus();
  }, [preferencesOpen]);

  function handleConsent(value: AnalyticsConsent) {
    try {
      window.localStorage.setItem(ANALYTICS_CONSENT_KEY, value);
      window.localStorage.removeItem(LEGACY_CONSENT_KEY);
    } catch {
      // The choice still applies to this page if browser storage is unavailable.
    }
    applyAnalyticsConsent(value);
    setConsent(value);
    setPreferencesOpen(false);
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
      {(consent === null || preferencesOpen) && (
        <section
          ref={panelRef}
          tabIndex={-1}
          aria-label="Analiz çerezi tercihleri"
          className="fixed bottom-16 sm:bottom-0 left-0 right-0 z-[9999] p-3 sm:p-4"
        >
          <div className="mx-auto max-w-4xl rounded-2xl bg-gray-900/95 backdrop-blur-sm p-4 sm:p-5 shadow-2xl border border-gray-700/50">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-4">
              <p className="text-sm text-gray-200 flex-1">
                Google Analytics ile ziyaretleri ve site kullanımını ölçmek için izin istiyoruz.{' '}
                <Link href="/cerez-politikasi" className="underline text-blue-400 hover:text-blue-300">
                  Çerez Politikası
                </Link>
              </p>
              <div className="flex gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => handleConsent('rejected')}
                  className="flex-1 sm:flex-none px-4 py-2 text-sm rounded-lg border border-gray-500 text-gray-300 hover:bg-gray-700 transition-colors"
                >
                  Reddet
                </button>
                <button
                  type="button"
                  onClick={() => handleConsent('accepted')}
                  className="flex-1 sm:flex-none px-4 py-2 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition-colors font-medium"
                >
                  Kabul Et
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
