'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { googleAnalyticsId, googleAnalyticsSetup } from '@/lib/googleAnalytics';
import { getTurkishCalendarContext } from '@/lib/recommendations/calendar';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';

const ANALYTICS_CONSENT_KEY = 'analytics_consent';
const LEGACY_CONSENT_KEY = 'cookie_consent';
const PROMPT_DISMISSED_DAY_KEY = 'analytics_prompt_dismissed_day';
const OPEN_PREFERENCES_EVENT = 'hizliulasim:open-cookie-preferences';
const PREFERENCES_DIALOG_ID = 'analytics-consent-dialog';
const CONSENT_BUTTON_CLASS = 'min-h-11 rounded-xl px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-dark-blue';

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
  Object.assign(window, { [`ga-disable-${googleAnalyticsId}`]: consent === 'rejected' });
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

export function CookiePreferencesButton({
  children = 'Gizlilik seçenekleri',
  className = 'hover:text-brand-dark-blue',
}: { children?: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-controls={PREFERENCES_DIALOG_ID}
      onClick={() => window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT))}
      className={className}
    >
      {children}
    </button>
  );
}

export default function CookieBanner() {
  const browsingShare = usePathname() === liveJourneyViewPath;

  useEffect(() => {
    if (browsingShare) Object.assign(window, { [`ga-disable-${googleAnalyticsId}`]: true });
  }, [browsingShare]);

  return browsingShare ? null : <SiteCookieBanner />;
}

function SiteCookieBanner() {
  const [consent, setConsent] = useState<AnalyticsConsent | null>();
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const dismissedDayFallback = useRef<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const shouldOpenDialog = preferencesOpen || (consent === null && !promptDismissed);

  useEffect(() => {
    function restoreConsent() {
      const saved = readAnalyticsConsent();
      applyAnalyticsConsent(saved);
      setConsent(saved);
    }

    function restorePromptDismissal() {
      const today = getTurkishCalendarContext(new Date()).localDate;
      let storedDay: string | null = null;
      try {
        storedDay = window.localStorage.getItem(PROMPT_DISMISSED_DAY_KEY);
      } catch {
        // Use the current document's dismissal if browser storage is unavailable.
      }
      setPromptDismissed(storedDay === today || dismissedDayFallback.current === today);
    }

    function handleStorage(event: StorageEvent) {
      if (event.key === ANALYTICS_CONSENT_KEY || event.key === LEGACY_CONSENT_KEY || event.key === null) {
        restoreConsent();
      }
      if (event.key === PROMPT_DISMISSED_DAY_KEY || event.key === null) {
        restorePromptDismissal();
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') restorePromptDismissal();
    }

    function openPreferences() {
      setPreferencesOpen(true);
    }

    restoreConsent();
    restorePromptDismissal();
    window.addEventListener('storage', handleStorage);
    window.addEventListener(OPEN_PREFERENCES_EVENT, openPreferences);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(OPEN_PREFERENCES_EVENT, openPreferences);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (shouldOpenDialog && !dialog.open) dialog.showModal();
    if (!shouldOpenDialog && dialog.open) dialog.close();
  }, [shouldOpenDialog]);

  function closePreferences() {
    if (consent === null) {
      const today = getTurkishCalendarContext(new Date()).localDate;
      try {
        window.localStorage.setItem(PROMPT_DISMISSED_DAY_KEY, today);
      } catch {
        dismissedDayFallback.current = today;
      }
      setPromptDismissed(true);
    }
    setPreferencesOpen(false);
  }

  function handleConsent(value: AnalyticsConsent) {
    try {
      window.localStorage.setItem(ANALYTICS_CONSENT_KEY, value);
      window.localStorage.removeItem(LEGACY_CONSENT_KEY);
      window.localStorage.removeItem(PROMPT_DISMISSED_DAY_KEY);
    } catch {
      // The choice still applies to this page if browser storage is unavailable.
    }
    applyAnalyticsConsent(value);
    setConsent(value);
    dismissedDayFallback.current = null;
    setPromptDismissed(false);
    setPreferencesOpen(false);
  }

  return (
    <>
      {process.env.NODE_ENV === 'production' && consent !== undefined && consent !== 'rejected' && (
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
        id={PREFERENCES_DIALOG_ID}
        ref={dialogRef}
        aria-labelledby="analytics-consent-title"
        aria-describedby="analytics-consent-description"
        onCancel={(event) => {
          event.preventDefault();
          closePreferences();
        }}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl bg-white bg-linear-to-b from-blue-50 via-white to-white p-5 text-slate-900 shadow-2xl ring-1 ring-slate-900/10 backdrop:bg-slate-950/60 sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-blue-100 text-blue-800">
              <ShieldCheck size={22} aria-hidden="true" />
            </span>
            <h2 id="analytics-consent-title" className="text-xl font-bold text-brand-dark-blue">
              Çerez tercihleri
            </h2>
          </div>
          <button
            type="button"
            aria-label="Çerez tercihlerini kapat"
            onClick={closePreferences}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <p id="analytics-consent-description" className="mt-4 text-sm leading-relaxed text-slate-700">
          Tercih yapana kadar Google Analytics’e çerezsiz ölçüm sinyalleri gönderilir.
          Kabul ederseniz analiz çerezleri kullanılır. Reddettiğinizde Google Analytics ölçümü durur.
        </p>
        <Link
          href="/cerez-politikasi"
          onClick={closePreferences}
          className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-2"
        >
          Çerez Politikası
        </Link>
        <div className="mt-3 grid grid-cols-[2fr_3fr] gap-3">
          <button
            type="button"
            onClick={() => handleConsent('rejected')}
            className={`${CONSENT_BUTTON_CLASS} font-medium text-brand-dark-blue underline underline-offset-4 hover:bg-blue-50`}
          >
            Reddet
          </button>
          <button
            type="button"
            onClick={() => handleConsent('accepted')}
            className={`${CONSENT_BUTTON_CLASS} bg-blue-700 bg-linear-to-r from-blue-600 to-blue-800 font-semibold text-white shadow-sm hover:from-blue-700 hover:to-blue-900`}
          >
            Kabul Et
          </button>
        </div>
      </dialog>
    </>
  );
}
