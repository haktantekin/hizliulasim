'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { appStores, mobilePlatform } from '@/lib/mobileDownload';

const redirectSeconds = 3;
const subscribe = () => () => {};
const currentPlatform = () => mobilePlatform(navigator);

export default function StoreRedirect() {
  const platform = useSyncExternalStore(subscribe, currentPlatform, () => null);
  const store = platform && appStores[platform];
  const [seconds, setSeconds] = useState(redirectSeconds);
  const [cancelled, setCancelled] = useState(false);

  useEffect(() => {
    if (!store || cancelled) return;
    const countdown = window.setInterval(() => setSeconds(value => Math.max(0, value - 1)), 1000);
    const redirect = window.setTimeout(() => {
      window.clearInterval(countdown);
      setSeconds(0);
      window.location.replace(store.url);
    }, redirectSeconds * 1000);
    return () => {
      window.clearInterval(countdown);
      window.clearTimeout(redirect);
    };
  }, [store, cancelled]);

  return (
    <>
      <h1 className="mt-6 text-2xl leading-tight font-bold text-balance">
        {store ? 'Uygulamamıza yönlendiriliyorsunuz' : 'Mobil uygulamamızı indirin'}
      </h1>
      <p className="mt-3 text-sm text-slate-600 tabular-nums" role="status">
        {store ? seconds && !cancelled
          ? `${store.name} ${seconds} saniye içinde açılacak.`
          : 'Mağaza açılmadıysa aşağıdaki bağlantıyı kullanın.'
          : 'Cihazınıza uygun mağazayı seçin.'}
      </p>
      <div className="mx-auto mt-7 grid max-w-64 gap-3">
        {(store ? [store] : Object.values(appStores)).map(({ name, url }) => (
          <a key={name} href={url} onClick={() => setCancelled(true)}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 font-semibold text-white hover:bg-blue-800">
            {name}<ArrowUpRight size={18} aria-hidden />
          </a>
        ))}
        <Link href="/" onNavigate={() => setCancelled(true)}
          className="flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-medium hover:bg-blue-50">
          <ArrowLeft size={16} aria-hidden /> Sitede kal
        </Link>
      </div>
    </>
  );
}
