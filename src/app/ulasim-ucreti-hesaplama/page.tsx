import type { Metadata } from 'next';
import TransitFareCalculator from '@/components/transit/TransitFareCalculator';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { ferryTariff, istanbulkartTariff, minibusTariff, minibusDistanceTariff, effectiveDate, verifiedDate } from '@/data/transit/istanbul-fares';
import { transitFarePath, transitFareTitle } from '@/lib/transit/fare-contract';

const description = 'İstanbul’da iki nokta arasındaki toplu taşıma ücretini hesaplayın. Metro, otobüs, minibüs, Marmaray, metrobüs ve vapur rotalarını ücret, süre ve yürüme mesafesine göre karşılaştırın.';

export const metadata: Metadata = {
  title: transitFareTitle,
  description,
  alternates: { canonical: transitFarePath },
};

const dateFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'Europe/Istanbul' });

export default function TransitFarePage() {
  return (
    <main className="container mx-auto max-w-5xl px-4 py-5 sm:py-8">
      <Breadcrumb className="mb-4" items={[{ label: transitFareTitle }]} />
      <h1 className="text-2xl font-bold text-brand-dark-blue sm:text-4xl">{transitFareTitle}</h1>
      <p className="mt-2 max-w-2xl text-sm text-gray-700 sm:text-base">{description}</p>
      <div className="mt-5">
        <TransitFareCalculator />
      </div>
      <details className="mt-4 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
        <summary className="cursor-pointer font-semibold text-brand-dark-blue">Hesaplama yöntemi ve tarife kaynakları</summary>
        <div className="mt-3 grid gap-2">
          <p>En ucuz seçeneği, fiyatı hesaplanabilen rotaları toplam ücrete göre sıralar. En rahat seçeneği, az aktarmaya ve kısa yürümeye öncelik verir.</p>
          <p>Hesap, kişiselleştirilmiş İstanbulkart ve varsa çıkış iadesi üzerinden yapılır. Minibüs için tam yolcu ücreti kullanılır. Bazı minibüs ücretleri mesafeden tahmin edilir. Yürüme ve aktarma süreleri tahminidir. Rota kaynaklarının minibüs kapsamı sınırlıdır.</p>
          <p>Tarife başlangıcı {dateFormat.format(new Date(effectiveDate))}. Son kontrol {dateFormat.format(new Date(verifiedDate))}.</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-brand-soft-blue">
            <li><a className="underline" href={istanbulkartTariff}>İBB İstanbulkart tarifesi</a></li>
            <li><a className="underline" href={minibusTariff}>İBB hat bazlı minibüs tarifeleri</a></li>
            <li><a className="underline" href={minibusDistanceTariff}>İBB minibüs mesafe tarifesi</a></li>
            <li><a className="underline" href={ferryTariff}>Şehir Hatları vapur tarifesi</a></li>
          </ul>
        </div>
      </details>
    </main>
  );
}
