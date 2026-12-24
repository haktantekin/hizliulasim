import Link from 'next/link';
import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { canonicalMetadata } from '@/lib/seoMetadata';
import OperatorFinder from '@/components/maps/OperatorFinder';

const title = 'Ücretsiz Wi-Fi Noktaları';
const description = 'Ücretsiz belediye Wi-Fi noktalarını bul, konumuna göre sırala ve yol tarifi al.';
const path = '/ucretsiz-wifi-noktalari';

export const metadata: Metadata = {
  ...canonicalMetadata(path), title, description,
  openGraph: { title: title + ' | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function WifiPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <Link href="/yol-tarifi?katman=ucretsiz-wifi-noktalari" prefetch={false}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50">
          <Route aria-hidden="true" className="size-4" /> Yol Tarifi
        </Link>
      </div>
      <Breadcrumb className="mb-5" items={[{ label: 'Ücretsiz Wi-Fi Noktaları' }]} />
      <p className="mb-4 text-sm leading-6 text-gray-700">
        İstanbul, İzmir, Konya ve Çanakkale’de belediyelerin listelediği ücretsiz Wi-Fi noktalarını ara.
        Bağlantı için kayıt gerekebilir. Kapsama alanı ve mekâna giriş koşulları değişebilir.
      </p>
      <OperatorFinder category="wifi" />
      <DataSourceNotice sources={['wifiIstanbul', 'wifiIzmir', 'wifiKonya', 'wifiCanakkale']}
        note="Kaynak tarihleri İstanbul için 2023, Konya için 2022, İzmir ve Çanakkale için 2026. Aktif bağlantı durumu doğrulanmadı. Aynı koordinattaki kayıtlar gruplandı, konum adları düzenlendi." />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        İlçe sınırları © <a className="underline" href="https://www.openstreetmap.org/copyright">OpenStreetMap katkıcıları</a> ve <a className="underline" href="https://github.com/topografya/veri">topografya/veri</a> (ODbL).
        {' '}<a className="underline" href="https://data.ibb.gov.tr/license">İBB</a>, <a className="underline" href="https://acikveri.bizizmir.com/tr/license">İzmir</a> ve <a className="underline" href="https://acikveri.canakkale.bel.tr/license">Çanakkale</a> açık veri lisansları.
        {' '}Konya Büyükşehir Belediyesi (<a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>).
      </p>
    </div>
  );
}
