import Link from 'next/link';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { Ship } from 'lucide-react';

export const metadata = {
  title: 'Vapur Hatları ve İskeleler',
  description: 'İstanbul, İzmir, Kocaeli ve Çanakkale vapur hatları, iskele haritaları ve İZDENİZ sefer saatleri.',
  alternates: { canonical: '/vapur-hatlari' },
};
const cities = [
  ['kocaeli','Kocaeli','Körfez vapur hatları, iskeleler ve planlı seferler'],
  ['canakkale','Çanakkale','GESTAŞ sefer tarifeleri ve duyurular'],
  ['istanbul', 'İstanbul', 'Vapur güzergâhları ve iskele haritası'],
  ['izmir', 'İzmir', 'İZDENİZ sefer saatleri, arabalı vapur ve iskeleler'],
];
export default function Page() {
  return (
    <main className="container mx-auto px-4 py-8">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Vapur Hatları</h1>
      <Breadcrumb className="my-4" items={[{ label: 'Vapur Hatları' }]} />
      <div className="grid gap-4 md:grid-cols-2">
        {cities.map(([slug, city, detail]) => (
          <Link
            key={slug}
            href={slug==='canakkale'?'/otobus-hatlari/canakkale#vapur':'/vapur-hatlari/' + slug}
            className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 hover:shadow-sm"
          >
            <Ship aria-hidden="true" className="shrink-0 text-brand-soft-blue" />
            <div>
              <h2 className="font-bold text-brand-dark-blue">{city}</h2>
              <p className="text-sm text-slate-600">{detail}</p>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
