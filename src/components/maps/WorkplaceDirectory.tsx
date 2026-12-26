import Link from 'next/link';
import { Coffee, Laptop } from 'lucide-react';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { venuePaths, type View } from '@/lib/workplaces';
import WorkplaceFinder from './WorkplaceFinder';

export default function WorkplaceDirectory({ view, title }: { view: View; title: string }) {
  const cafes = view === 'cafes';
  const Icon = cafes ? Laptop : Coffee;
  return (
    <div className="container mx-auto px-4 py-6">
      <Breadcrumb className="mb-4" items={[{ label: title }]} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div>
          <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">{title}</h1>
          <p className="mt-1 text-sm leading-6 text-gray-700">
            {cafes
              ? 'İstanbul’da en yakın kafeleri görmek için konumunu kullan.'
              : 'İstanbul’da ders çalışmak veya bilgisayarını açmak için bir yer bul.'}
          </p>
        </div>
        <Link
          href={cafes ? venuePaths.work : venuePaths.cafes}
          prefetch={false}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-brand-dark-blue hover:bg-blue-50"
        >
          <Icon className="size-4" aria-hidden="true" />
          {cafes ? 'Çalışılabilecek Mekanlar' : 'Yakınımdaki Kafeler'}
        </Link>
      </div>
      <WorkplaceFinder view={view} />
      {!cafes && (
        <p className="my-4 text-sm leading-6 text-gray-700">
          Bazı kütüphaneler öğrenci kartı, ortak çalışma alanları üyelik veya ücret isteyebilir. Gitmeden önce
          giriş koşullarını kontrol et.{' '}
          <Link className="font-semibold underline" href="/yakindaki-kutuphaneler">
            Türkiye genelindeki kütüphaneler
          </Link>
        </p>
      )}
      <DataSourceNotice
        sources={['openStreetMap']}
        note="Yalnızca bilgisi bulunan özellikler gösterilir. Açık ve kapalı bilgisi İstanbul saatine göre hesaplanır. Özel günlerde saatler değişebilir."
      />
      <p className="mt-3 text-xs leading-5 text-gray-600">
        Mekanlar ©{' '}
        <a href="https://www.openstreetmap.org/copyright" className="underline">
          OpenStreetMap katkıcıları
        </a>{' '}
        ve Hızlı Ulaşım düzenlemeleri. İlçe sınırları{' '}
        <a href="https://github.com/topografya/veri" className="underline">
          topografya/veri
        </a>
        .{' '}
        <a className="underline" href="/api/istanbul-mekanlari" download="istanbul-mekanlari.json">
          İstanbul mekanları (JSON)
        </a>{' '}
        ·{' '}
        <a className="underline" href="https://opendatacommons.org/licenses/odbl/1-0/">
          ODbL 1.0
        </a>
      </p>
    </div>
  );
}
