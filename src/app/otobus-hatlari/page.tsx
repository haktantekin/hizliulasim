import { regions } from '@/lib/regional';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, MapPinned } from 'lucide-react';
import StructuredData from '@/components/seo/StructuredData';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { ADANA_BUS_PATH } from '@/lib/adanaBus';
import { ANKARA_BUS_PATH } from '@/lib/egoBus';
import { ESKISEHIR_BUS_PATH } from '@/lib/eskisehirBus';
import { IZMIR_BUS_PATH } from '@/lib/eshotBus';
import { KONYA_BUS_PATH } from '@/lib/konyaBus';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com';
const PATH = '/otobus-hatlari';
const OTHER_CITIES = [
  ...regions,
  { name: 'Gaziantep', href: '/otobus-hatlari/gaziantep', detail: 'GAZİULAŞ, tramvay ve Gaziray' },
  { name: 'Adana', href: ADANA_BUS_PATH, detail: 'Adana Büyükşehir Belediyesi otobüs hatları' },
  { name: 'Eskişehir', href: ESKISEHIR_BUS_PATH, detail: 'Eskişehir Büyükşehir Belediyesi otobüs hatları' },
  { name: 'Konya', href: KONYA_BUS_PATH, detail: 'Konya Büyükşehir Belediyesi otobüs hatları' },
];
const CITIES = [
  { name: 'İstanbul', href: '/otobus-hatlari/istanbul', detail: 'İETT otobüs hatları' },
  { name: 'Ankara', href: ANKARA_BUS_PATH, detail: 'EGO, ÖHO ve ÖTA otobüs hatları' },
  { name: 'İzmir', href: IZMIR_BUS_PATH, detail: 'ESHOT otobüs hatları' },
  ...OTHER_CITIES.toSorted((a, b) => a.name.localeCompare(b.name, 'tr')),
];
const CITY_NAMES = 'İstanbul, Ankara, İzmir, Kocaeli ve diğer şehirlerde';
const DESCRIPTION = `${CITY_NAMES} otobüs hatlarını, güzergâhlarını ve hareket saatlerini inceleyin.`;

export const metadata: Metadata = {
  title: 'Otobüs Hatları',
  description: DESCRIPTION,
  alternates: { canonical: PATH },
};

export default function OtobusHatlariPage() {
  return (
    <main className="container mx-auto px-4 py-8">
      <StructuredData id="schema-bus-directory" data={{
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: 'Otobüs Hatları',
        description: DESCRIPTION,
        url: `${SITE_URL}${PATH}`,
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: CITIES.length,
          itemListElement: CITIES.map((city, index) => ({
            '@type': 'ListItem', position: index + 1, name: city.name, url: `${SITE_URL}${city.href}`,
          })),
        },
      }} />
      <h1 className="text-xl font-bold text-brand-soft-blue">Otobüs Hatları</h1>
      <p className="mt-1 text-sm text-gray-600">Hatları, durakları, sefer saatlerini ve kart hizmetlerini görmek için bir şehir seçin.</p>
      <Breadcrumb className="my-5" items={[{ label: 'Otobüs Hatları' }]} />

      <section aria-labelledby="bus-cities-heading">
        <h2 id="bus-cities-heading" className="mb-3 text-lg font-semibold text-gray-900">İller</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {CITIES.map((city) => (
            <Link key={city.href} href={city.href} prefetch={false} className="group flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 transition hover:border-brand-light-blue hover:shadow-sm">
              <span className="rounded-full bg-blue-50 p-3 text-brand-soft-blue"><MapPinned size={24} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-gray-900 group-hover:text-brand-soft-blue">{city.name}</span>
                <span className="mt-1 block text-xs text-gray-500">{city.detail}</span>
              </span>
              <ChevronRight size={18} aria-hidden="true" className="text-gray-300 group-hover:text-brand-soft-blue" />
            </Link>
          ))}
        </div>
      </section>
      <Link href="/otobus-duraklari" prefetch={false} className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-dark-blue underline underline-offset-4">
        İstanbul otobüs durakları
        <ChevronRight size={16} aria-hidden="true" />
      </Link>
      <DataSourceNotice sources={['iett', 'ibbOpenData', 'egoTimetables', 'eshotGtfs', 'adanaBusTimetables', 'eskisehirBusTimetables', 'konyaGtfs', 'gaziantepGtfs']} />
    </main>
  );
}
