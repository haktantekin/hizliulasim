'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, X } from 'lucide-react';
import {
  androidAppLink, appleBannerContent, hasAndroidApp, mobileAgents, mobileDownloadPath, mobilePlatform,
} from '@/lib/mobileDownload';
import { liveJourneyViewPath } from '@/lib/transit/live-journey';

const dismissalKey = 'hu_mobile_download_dismissed';
const subscribe = () => () => {};

// Like CookieBanner, change only the temporary stylesheet before the first
// paint. The banner and its spacer appear together, without shifting the page.
const prepareBanner = `(() => {
  const sheet = document.currentScript?.previousElementSibling?.sheet;
  const ua = navigator.userAgent;
  if (!sheet || ${mobileAgents.app}.test(ua) || ${mobileAgents.windowsPhone}.test(ua)
    || matchMedia('(display-mode: standalone)').matches) return;
  if (!${mobileAgents.android}.test(ua) && ${mobileAgents.safari}.test(ua)) return;
  if (!${mobileAgents.android}.test(ua) && !${mobileAgents.ios}.test(ua)
    && !(${mobileAgents.mac}.test(ua) && navigator.maxTouchPoints > 1)) return;
  try { if (sessionStorage.getItem('${dismissalKey}') === '1') return; } catch {}
  sheet.disabled = true;
})();`;

function shouldOfferDownload() {
  const platform = mobilePlatform(navigator);
  if (!platform || (platform === 'ios' && mobileAgents.safari.test(navigator.userAgent))
    || mobileAgents.app.test(navigator.userAgent)
    || window.matchMedia('(display-mode: standalone)').matches) return false;
  try {
    return sessionStorage.getItem(dismissalKey) !== '1';
  } catch {
    return true;
  }
}

function hideBanner(pathname: string) {
  return pathname === mobileDownloadPath || pathname === '/yol-tarifi' || pathname === liveJourneyViewPath;
}

// Safari owns both the install check and the localized Open/View button.
export function AppleAppBanner() {
  const pathname = usePathname();
  return hideBanner(pathname) ? null : <meta name="apple-itunes-app" content={appleBannerContent(pathname)} />;
}

function useAndroidAppLink(enabled: boolean, pathname: string) {
  const [target, setTarget] = useState<{ page: string; href: string }>();
  useEffect(() => {
    if (!enabled || mobilePlatform(navigator) !== 'android') return;
    let request = 0;
    async function refresh() {
      const current = ++request;
      const installed = await hasAndroidApp(navigator);
      if (request !== current) return;
      setTarget(installed ? { page: pathname, href: androidAppLink(window.location) } : undefined);
    }
    function resume() {
      if (document.visibilityState === 'visible') void refresh();
    }
    void refresh();
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      request++;
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [enabled, pathname]);
  return target?.page === pathname ? target.href : undefined;
}

export default function MobileDownloadBanner() {
  const pathname = usePathname();
  const [closed, setClosed] = useState(false);
  const visible = useSyncExternalStore<boolean | undefined>(subscribe, shouldOfferDownload, () => undefined);
  const hidden = closed || hideBanner(pathname);
  const appLink = useAndroidAppLink(visible === true && !hidden, pathname);
  if (visible === false || hidden) return null;

  function dismiss() {
    setClosed(true);
    try {
      sessionStorage.setItem(dismissalKey, '1');
    } catch {
      // Keep the banner closed during client navigation even without storage.
    }
  }

  return (
    <aside aria-label="Hızlı Ulaşım mobil uygulaması" data-mobile-download-banner>
      {visible === undefined && (
        <>
          <style>{'[data-mobile-download-banner]{display:none!important}'}</style>
          <script dangerouslySetInnerHTML={{ __html: prepareBanner }} />
        </>
      )}
      <div className="fixed inset-x-0 top-0 z-[1100] bg-white pt-[env(safe-area-inset-top)] shadow-[0_1px_0_rgba(48,66,105,0.12)]">
        <div className="mx-auto flex h-[var(--download-bar-height)] max-w-2xl items-center pr-2">
          <button type="button" onClick={dismiss} aria-label="Uygulama bandını kapat"
            className="grid h-full w-8 shrink-0 place-items-center text-slate-400 hover:text-brand-dark-blue">
            <X aria-hidden size={15} strokeWidth={3} />
          </button>
          <Link href={appLink ?? mobileDownloadPath} prefetch={false}
            aria-label={appLink ? 'Uygulamada Aç' : 'Hızlı Ulaşım uygulamasını indir'}
            onClick={appLink ? event => {
              // Route tabs can update the query without changing the pathname.
              event.currentTarget.href = androidAppLink(window.location);
            } : undefined}
            className="group flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-blue-600">
            <Image src="/apple-touch-icon.png" alt="" width={38} height={38} unoptimized className="shrink-0 rounded-[9px]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm leading-5 font-semibold text-slate-900">
                {appLink ? 'Hızlı Ulaşım' : 'Hızlı Ulaşım Mobil'}
              </span>
              {appLink ? (
                <span className="flex items-center gap-1 text-xs text-brand-dark-blue">
                  <Check aria-hidden size={13} strokeWidth={2.5} /> Yüklü
                </span>
              ) : <span className="block truncate text-xs text-brand-dark-blue">Uygulamayı indir</span>}
            </span>
            <span className="shrink-0 rounded-md bg-blue-700 px-2.5 py-1 text-sm font-semibold text-white group-hover:bg-blue-800">
              {appLink ? 'Uygulamada Aç' : 'İndir'}
            </span>
          </Link>
        </div>
      </div>
    </aside>
  );
}
