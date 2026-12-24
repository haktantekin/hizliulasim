import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import OperatorFinder from '@/components/maps/OperatorFinder';

const title = 'Semt Pazarları';
const description = 'İstanbul, İzmir ve Konya’da semt pazarlarını gün ve ilçeye göre ara. Yakınındaki pazarları haritada gör ve yol tarifi al.';
const path = '/semt-pazarlari';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function MarketPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=semt-pazarlari" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Semt Pazarları' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        İstanbul, İzmir ve Konya’da semt pazarlarını ilçeye ve haftanın gününe göre bul.
        {' '}Diğer iller için <a href="https://www.hal.gov.tr/Sayfalar/Pazar-Yerleri.aspx" className="font-semibold underline" target="_blank" rel="noopener noreferrer">Ticaret Bakanlığı pazar yeri sorgulamasını</a> kullanabilirsin.
      </p>
      <OperatorFinder category="market" />
      <DataSourceNotice sources={['marketIstanbul', 'marketIstanbulOther', 'marketIzmir', 'marketKonya', 'marketSelcuklu', 'marketHks']}
        note="İstanbul için 2024 ve 2025, İzmir için 2026, Konya için 2024 listeleri kullanıldı. Aynı konumdaki kayıtlar birleştirildi. Konya’da bazı günler Hal Kayıt Sistemi’nden tamamlandı. Bayramlarda ve özel günlerde takvim değişebilir." />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        Açık veri lisansları · <a className="underline" href="https://data.ibb.gov.tr/license">İstanbul</a>, <a className="underline" href="https://acikveri.bizizmir.com/tr/license">İzmir</a> ve <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">Konya (CC BY 4.0)</a>.
        {' '}İlçe kontrolü © <a className="underline" href="https://www.openstreetmap.org/copyright">OpenStreetMap katkıcıları</a> ve <a className="underline" href="https://github.com/topografya/veri">topografya/veri</a> (ODbL).
      </p>
    </div>
  );
}
