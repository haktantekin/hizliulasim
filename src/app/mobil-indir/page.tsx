import type { Metadata } from 'next';
import Image from 'next/image';
import StoreRedirect from './StoreRedirect';

export const metadata: Metadata = {
  title: 'Mobil Uygulamayı İndir',
  description: 'Hızlı Ulaşım mobil uygulamasını App Store veya Google Play üzerinden indirin.',
  robots: { index: false, follow: true },
};

export default function MobileDownloadPage() {
  return (
    <main data-mobile-download-screen className="grid min-h-dvh place-items-center bg-linear-to-b from-blue-50 to-white px-5 py-10 text-center text-brand-dark-blue">
      <div className="w-full max-w-sm">
        <Image src="/apple-touch-icon.png" width={80} height={80} unoptimized alt=""
          className="mx-auto rounded-[20px] shadow-lg shadow-blue-950/10" />
        <p className="mt-4 text-lg font-bold">Hızlı Ulaşım</p>
        <StoreRedirect />
      </div>
    </main>
  );
}
