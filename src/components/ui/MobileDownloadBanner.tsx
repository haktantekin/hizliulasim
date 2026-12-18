'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { mobileAgents, mobileDownloadPath, mobilePlatform } from '@/lib/mobileDownload';

const dismissalKey = 'hu_mobile_download_dismissed';
const subscribe = () => () => {};

// Like CookieBanner, change only the temporary stylesheet before the first
// paint. The banner and its spacer appear together, without shifting the page.
const prepareBanner = `(() => {
  const sheet = document.currentScript?.previousElementSibling?.sheet;
  const ua = navigator.userAgent;
  if (!sheet || ${mobileAgents.app}.test(ua) || ${mobileAgents.windowsPhone}.test(ua)
    || matchMedia('(display-mode: standalone)').matches) return;
  if (!${mobileAgents.android}.test(ua) && !${mobileAgents.ios}.test(ua)
    && !(${mobileAgents.mac}.test(ua) && navigator.maxTouchPoints > 1)) return;
  try { if (sessionStorage.getItem('${dismissalKey}') === '1') return; } catch {}
  sheet.disabled = true;
})();`;

function shouldOfferDownload() {
  if (!mobilePlatform(navigator) || mobileAgents.app.test(navigator.userAgent)
    || window.matchMedia('(display-mode: standalone)').matches) return false;
  try {
    return sessionStorage.getItem(dismissalKey) !== '1';
  } catch {
    return true;
  }
}

export default function MobileDownloadBanner() {
  const pathname = usePathname();
  const [closed, setClosed] = useState(false);
  const visible = useSyncExternalStore<boolean | undefined>(subscribe, shouldOfferDownload, () => undefined);
  if (visible === false || closed || pathname === mobileDownloadPath) return null;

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
          <button type="button" onClick={dismiss} aria-label="İndirme bandını kapat"
            className="grid h-full w-8 shrink-0 place-items-center text-slate-400 hover:text-brand-dark-blue">
            <X aria-hidden size={15} strokeWidth={3} />
          </button>
          <Link href={mobileDownloadPath} prefetch={false}
            className="group flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-blue-600">
            <Image src="/apple-touch-icon.png" alt="" width={38} height={38} unoptimized className="shrink-0 rounded-[9px]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm leading-5 font-semibold text-slate-900">Hızlı Ulaşım Mobil</span>
              <span className="block truncate text-xs text-brand-dark-blue">Uygulamayı indir</span>
            </span>
            <span className="shrink-0 rounded-md bg-blue-700 px-2.5 py-1 text-sm font-semibold text-white group-hover:bg-blue-800">İndir</span>
          </Link>
        </div>
      </div>
    </aside>
  );
}
