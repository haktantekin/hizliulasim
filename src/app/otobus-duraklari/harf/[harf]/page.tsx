import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import Breadcrumb from '@/components/ui/Breadcrumb';
import DataSourceNotice from '@/components/ui/DataSourceNotice';
import { getStopGroups } from '@/services/bus-directory';

type Props = { params: Promise<{ harf: string }> };

async function findGroup(params: Props['params']) {
  const { harf } = await params;
  if (!/^(?:[a-z]|0-9)$/.test(harf)) notFound();
  const group = (await getStopGroups()).find(({ key }) => key === harf);
  if (!group) notFound();
  return group;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const group = await findGroup(params);
  return {
    title: group.label + ' ile Başlayan İstanbul Otobüs Durakları',
    description: 'İstanbul’da adı ' + group.label + ' ile başlayan İETT duraklarını koduyla bulun. Durak konumuna ve geçen hatlara ulaşın.',
    alternates: { canonical: group.href },
  };
}

export default async function StopLetterPage({ params }: Props) {
  await connection();
  const { label, stops } = await findGroup(params);
  const order = new Intl.Collator('tr-TR', { numeric: true });
  const sorted = [...stops].sort((a, b) => order.compare(a.name, b.name) || order.compare(a.code, b.code));
  return (
    <main className="container mx-auto px-4 py-6">
      <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{label} ile Başlayan İstanbul Otobüs Durakları</h1>
      <Breadcrumb className="my-4" items={[{ label: 'Otobüs Durakları', href: '/otobus-duraklari' }, { label }]} />
      <p className="mb-5 text-sm text-gray-600">Aynı adlı durakları ayırt etmek için durak kodunu kontrol edin.</p>
      <ul className="grid gap-x-5 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map(({ name, code, href }) => (
          <li key={code} className="border-b border-gray-100">
            <Link href={href} prefetch={false} className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm text-gray-900 hover:text-brand-soft-blue">
              {name} <span className="text-xs text-gray-600">{code}</span>
            </Link>
          </li>
        ))}
      </ul>
      <DataSourceNotice sources={['iett', 'ibbOpenData']} />
    </main>
  );
}
