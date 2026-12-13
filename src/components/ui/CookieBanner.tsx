'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { analyticsConsentKey, type AnalyticsConsent } from '@/lib/googleAnalytics';
import { getTurkishCalendarContext } from '@/lib/recommendations/calendar';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';

const LEGACY_CONSENT_KEY = 'cookie_consent';
const PROMPT_DISMISSED_DAY_KEY = 'analytics_prompt_dismissed_day';
const OPEN_PREFERENCES_EVENT = 'hizliulasim:open-cookie-preferences';
const PREFERENCES_DIALOG_ID = 'analytics-consent-dialog';
const CookieConsentContext = createContext<AnalyticsConsent | null | undefined>(undefined);

export function useCookieConsent() {
  return useContext(CookieConsentContext);
}

export function openCookiePreferences() {
  window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
}
const CONSENT_BUTTON_CLASS = 'min-h-11 rounded-xl px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-dark-blue';

function readAnalyticsConsent(): AnalyticsConsent | null {
  try {
    const saved = window.localStorage.getItem(analyticsConsentKey);
    if (saved === 'accepted' || saved === 'rejected') return saved;

    // Preserve earlier opt-outs. The old banner did not ask for analytics specifically.
    if (window.localStorage.getItem(LEGACY_CONSENT_KEY) === 'rejected') return 'rejected';
  } catch {}
  return null;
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
      onClick={openCookiePreferences}
      className={className}
    >
      {children}
    </button>
  );
}

export default function CookieBanner({ children }: { children: ReactNode }) {
  const browsingShare = usePathname()?.replace(/\/+$/, '') === liveJourneyViewPath;
  return browsingShare ? children : <SiteCookieBanner>{children}</SiteCookieBanner>;
}

function SiteCookieBanner({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<AnalyticsConsent | null>();
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const currentChoice = useRef<AnalyticsConsent | null>(null);
  const dismissedDayFallback = useRef<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const shouldOpenDialog = preferencesOpen || (consent === null && !promptDismissed);

  useEffect(() => {
    function restoreConsent() {
      const choice = readAnalyticsConsent();
      currentChoice.current = choice;
      window.setGoogleAnalyticsConsent?.(choice);
      setConsent(choice);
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
      if (event.key === analyticsConsentKey || event.key === LEGACY_CONSENT_KEY || event.key === null) {
        const choice = readAnalyticsConsent();
        if (currentChoice.current !== choice) {
          currentChoice.current = choice;
          window.setGoogleAnalyticsConsent?.(choice ?? 'rejected');
          setConsent(choice);
        }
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
      window.localStorage.setItem(analyticsConsentKey, value);
      window.localStorage.removeItem(LEGACY_CONSENT_KEY);
      window.localStorage.removeItem(PROMPT_DISMISSED_DAY_KEY);
    } catch {
      // The choice still applies to this page if browser storage is unavailable.
    }
    if (currentChoice.current !== value) {
      currentChoice.current = value;
      window.setGoogleAnalyticsConsent?.(value);
    }
    setConsent(value);
    dismissedDayFallback.current = null;
    setPromptDismissed(false);
    setPreferencesOpen(false);
  }

  return (
    <CookieConsentContext.Provider value={consent}>
      {children}
      <dialog
        id={PREFERENCES_DIALOG_ID}
        ref={dialogRef}
        aria-labelledby="analytics-consent-title"
        aria-describedby="analytics-consent-description"
        onCancel={(event) => {
          event.preventDefault();
          closePreferences();
        }}
        className="fixed inset-x-0 top-auto bottom-3 mx-auto my-0 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 shadow-2xl ring-1 ring-slate-900/10 backdrop:bg-slate-950/20 sm:p-5"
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
        <p id="analytics-consent-description" className="mt-1 text-sm leading-snug text-slate-700">
          Kabul ederseniz Google Analytics çerezleri etkinleşir ve Yol Tarifi sayfasındaki harita yüklenir.
          Reddederseniz analiz çerezleri kaldırılır. Haritasız rota arayabilirsiniz.
          Sitenin ayrı kullanım sayacı çerez kullanmaz.
        </p>
        <Link
          href="/cerez-politikasi"
          onClick={closePreferences}
          className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-2"
        >
          Çerez Politikası
        </Link>
        <div className="mt-1 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleConsent('rejected')}
            className={`${CONSENT_BUTTON_CLASS} border border-blue-700 font-semibold text-blue-800 hover:bg-blue-50`}
          >
            Reddet
          </button>
          <button
            type="button"
            onClick={() => handleConsent('accepted')}
            className={`${CONSENT_BUTTON_CLASS} border border-blue-700 font-semibold text-blue-800 hover:bg-blue-50`}
          >
            Kabul Et
          </button>
        </div>
      </dialog>
    </CookieConsentContext.Provider>
  );
}
