'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getTurkishCalendarContext } from '@/lib/recommendations/calendar';
import { mobileDownloadPath } from '@/lib/mobileDownload';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';
import { reportAnonymousStatistic } from '@/components/analytics/trafficCheck';

type CookieConsent = 'accepted' | 'rejected';

// Keep existing choices and dismissals for the directions map.
const CONSENT_KEY = 'analytics_consent';
const ACTIVITY_KEY = 'hu_activity_consent_v1';
const LEGACY_CONSENT_KEY = 'cookie_consent';
const PROMPT_DISMISSED_DAY_KEY = 'analytics_prompt_dismissed_day';
const OPEN_PREFERENCES_EVENT = 'hizliulasim:open-cookie-preferences';
const PREFERENCES_DIALOG_ID = 'cookie-consent-dialog';
const CookieConsentContext = createContext<CookieConsent | null | undefined>(undefined);
const ActivityContext = createContext<CookieConsent | null | undefined>(undefined);
const AggregateContext = createContext(false);

// Render the notice in its final position before the page paints. Only the temporary
// stylesheet changes here. React restores consent and controls all permissions below.
const prepareNotice = `(() => {
  const sheet = document.currentScript?.previousElementSibling?.sheet;
  if (!sheet) return;
  try {
    const saved = localStorage.getItem('${CONSENT_KEY}');
    if (saved === 'accepted' || saved === 'rejected' || localStorage.getItem('${LEGACY_CONSENT_KEY}') === 'rejected') return;
    const day = localStorage.getItem('${PROMPT_DISMISSED_DAY_KEY}');
    if (day) {
      const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
      const parts = Object.fromEntries(format.formatToParts(new Date()).map(part => [part.type, part.value]));
      if (day === [parts.year, parts.month, parts.day].join('-')) return;
    }
  } catch {}
  sheet.disabled = true;
})();`;

export function useAggregateEnabled() {
  return useContext(AggregateContext);
}

export function useActivityConsent() {
  return useContext(ActivityContext);
}

export function readActivityConsent() {
  return readConsent(ACTIVITY_KEY);
}

export function useCookieConsent() {
  return useContext(CookieConsentContext);
}

export function openCookiePreferences() {
  window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
}
const CONSENT_BUTTON_CLASS = 'min-h-11 rounded-xl px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-dark-blue';

function readConsent(key: string): CookieConsent | null {
  try {
    const saved = window.localStorage.getItem(key);
    if (saved === 'accepted' || saved === 'rejected') return saved;

    // Preserve earlier opt-outs without treating legacy opt-ins as map consent.
    if (key === CONSENT_KEY && window.localStorage.getItem(LEGACY_CONSENT_KEY) === 'rejected') return 'rejected';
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

type BannerProps = { children: ReactNode; activityEnabled?: boolean };

export default function CookieBanner({ children, activityEnabled }: BannerProps) {
  const browsingShare = usePathname()?.replace(/\/+$/, '') === liveJourneyViewPath;
  return browsingShare ? children : <SiteCookieBanner activityEnabled={activityEnabled}>{children}</SiteCookieBanner>;
}

function SiteCookieBanner({ children, activityEnabled }: BannerProps) {
  const [consent, setConsent] = useState<CookieConsent | null>();
  const [activity, setActivity] = useState<CookieConsent | null>();
  const volatileChoice = useRef(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const dismissedDayFallback = useRef<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const showNotice = (consent === undefined || consent === null) && !promptDismissed && !preferencesOpen
    && pathname !== '/yol-tarifi' && pathname !== mobileDownloadPath;
  const aggregateEnabled = Boolean(activityEnabled && activity !== undefined && activity !== 'accepted'
    && consent !== undefined && (consent !== null || promptDismissed));

  useEffect(() => {
    function restoreConsent() {
      if (volatileChoice.current) return;
      setConsent(readConsent(CONSENT_KEY));
      setActivity(readActivityConsent());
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
      if (event.key === CONSENT_KEY || event.key === LEGACY_CONSENT_KEY || event.key === ACTIVITY_KEY || event.key === null) {
        volatileChoice.current = false;
        restoreConsent();
      }
      if (event.key === PROMPT_DISMISSED_DAY_KEY || event.key === null) {
        restorePromptDismissal();
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        restoreConsent();
        restorePromptDismissal();
      }
    }

    function openPreferences() {
      setPreferencesOpen(true);
    }

    restoreConsent();
    restorePromptDismissal();
    window.addEventListener('storage', handleStorage);
    window.addEventListener('pageshow', handleVisibilityChange);
    window.addEventListener(OPEN_PREFERENCES_EVENT, openPreferences);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('pageshow', handleVisibilityChange);
      window.removeEventListener(OPEN_PREFERENCES_EVENT, openPreferences);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (preferencesOpen && !dialog.open) {
      dialog.querySelector('form')?.reset();
      dialog.showModal();
    }
    if (!preferencesOpen && dialog.open) dialog.close();
  }, [preferencesOpen]);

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

  function handleConsent(value: CookieConsent, measurement: CookieConsent) {
    try {
      if (activityEnabled) window.localStorage.setItem(ACTIVITY_KEY, measurement);
      window.localStorage.setItem(CONSENT_KEY, value);
      volatileChoice.current = false;
      window.localStorage.removeItem(LEGACY_CONSENT_KEY);
      window.localStorage.removeItem(PROMPT_DISMISSED_DAY_KEY);
    } catch {
      volatileChoice.current = true;
    }
    if (activityEnabled && (value !== consent || activity !== measurement)) {
      // Count explicit choices without a session identifier, path or referrer.
      void reportAnonymousStatistic('/api/analytics/activity', { type: 'choice', choice: measurement, map: value });
    }
    setConsent(value);
    setActivity(measurement);
    dismissedDayFallback.current = null;
    setPromptDismissed(false);
    setPreferencesOpen(false);
  }

  return (
    <CookieConsentContext.Provider value={consent}>
      <ActivityContext.Provider value={activityEnabled ? activity : null}>
        {showNotice && consent === undefined && (
          <>
            <style>{'[data-cookie-notice]{display:none!important}'}</style>
            <script dangerouslySetInnerHTML={{ __html: prepareNotice }} />
          </>
        )}
        {showNotice && (
          <aside data-cookie-notice aria-label="Gizlilik tercihleri" className="mx-auto mt-2 flex max-w-5xl flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 max-md:mx-3 md:gap-4">
            <div className="flex w-full items-start justify-between gap-2 md:w-auto md:flex-1">
              <p className="self-center text-xs leading-4 sm:text-sm">
                {activityEnabled ? 'Yol Tarifi haritası ve sekme bazlı kullanım ölçümü isteğe bağlıdır. Anonim istatistikler ayrı tutulur.' : 'Yol Tarifi haritası için dış harita hizmetlerine bağlanmak isteğe bağlıdır.'}
              </p>
              <button type="button" aria-label="Bugün kapat" onClick={closePreferences} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-slate-200">
                <X size={18} aria-hidden />
              </button>
            </div>
            <div className="grid w-full grid-cols-3 gap-1 text-xs font-semibold md:w-auto md:text-sm">
              <button type="button" className="min-h-11 rounded-lg border border-slate-300 bg-white px-1 text-brand-dark-blue hover:bg-blue-50 md:px-3" onClick={() => handleConsent('rejected', 'rejected')}>Reddet</button>
              <button type="button" className="min-h-11 rounded-lg border border-slate-300 bg-white px-1 text-brand-dark-blue hover:bg-blue-50 md:px-3" onClick={() => handleConsent('accepted', 'accepted')}>Kabul et</button>
              <CookiePreferencesButton className="min-h-11 rounded-lg px-1 text-brand-dark-blue underline underline-offset-2 hover:bg-blue-50">Ayarlar</CookiePreferencesButton>
            </div>
          </aside>
        )}
        <AggregateContext.Provider value={aggregateEnabled}>{children}</AggregateContext.Provider>
      </ActivityContext.Provider>
      <dialog
        id={PREFERENCES_DIALOG_ID}
        ref={dialogRef}
        aria-labelledby="cookie-consent-title"
        aria-describedby="cookie-consent-description"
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
            <h2 id="cookie-consent-title" className="text-xl font-bold text-brand-dark-blue">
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
        <form onSubmit={(event) => {
          event.preventDefault();
          const choices = new FormData(event.currentTarget);
          handleConsent(choices.has('map') ? 'accepted' : 'rejected', choices.has('activity') ? 'accepted' : 'rejected');
        }}>
          <p id="cookie-consent-description" className="my-2 text-sm text-slate-700">
            Tercihlerinizi ayrı ayrı seçebilirsiniz. Rota aramak için izin gerekmez.
          </p>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm">
            <input name="map" type="checkbox" defaultChecked={consent === 'accepted'} className="mt-0.5 size-5 shrink-0 accent-blue-700" />
            <span><strong className="block">Yol Tarifi haritası</strong>Haritayı yüklemek için Google Maps, Mapbox veya OpenStreetMap’e bağlanılmasına izin veriyorum.</span>
          </label>
          {activityEnabled && (
            <label className="mt-2 flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm">
              <input name="activity" type="checkbox" defaultChecked={activity === 'accepted'} className="mt-0.5 size-5 shrink-0 accent-blue-700" />
              <span><strong className="block">Kullanım hareketleri</strong>Son 30 dakikadaki geçişlerimin, tıklamalarımın, kaydırma ve bekleme bilgilerimin sekme bazında gösterilmesine izin veriyorum. Yazdıklarım ve konumum kaydedilmez.</span>
            </label>
          )}
          {activityEnabled && (
            <p className="mt-2 text-sm text-slate-700">
              Tümünü reddetseniz de sayfa türü ve ekran genişliği grubuna göre süre, kaydırma, tıklama,
              rota ve tarife kullanımı ile durak yükleme sonuçları anonim sayılır. Bu özete sekme kodu eklenmez.
            </p>
          )}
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
              onClick={() => handleConsent('rejected', 'rejected')}
              className={`${CONSENT_BUTTON_CLASS} border border-blue-700 font-semibold text-blue-800 hover:bg-blue-50`}
            >
              Tümünü reddet
            </button>
            <button
              type="button"
              onClick={() => handleConsent('accepted', 'accepted')}
              className={`${CONSENT_BUTTON_CLASS} border border-blue-700 font-semibold text-blue-800 hover:bg-blue-50`}
            >
              Tümünü kabul et
            </button>
          </div>
          <button type="submit" className={`${CONSENT_BUTTON_CLASS} mt-2 w-full bg-blue-700 font-semibold text-white hover:bg-blue-800`}>
            Seçimlerimi kaydet
          </button>
        </form>
      </dialog>
    </CookieConsentContext.Provider>
  );
}
