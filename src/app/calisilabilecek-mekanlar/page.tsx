import type { Metadata } from 'next';
import WorkplaceDirectory from '@/components/maps/WorkplaceDirectory';
import { canonicalMetadata } from '@/lib/seoMetadata';
import { venueCity, venuePaths } from '@/lib/workplaces';

const title = 'Çalışılabilecek Mekanlar';
const description =
  'İstanbul, Ankara ve İzmir’de kütüphaneleri, ortak çalışma alanlarını ve laptop kullanımına uygun kafeleri keşfet. Konumuna göre sırala ve yol tarifi al.';
const path = venuePaths.work;

export const metadata: Metadata = {
  ...canonicalMetadata(path),
  title: title + ' | İstanbul, Ankara ve İzmir',
  description,
  openGraph: { title: title + ' | İstanbul, Ankara ve İzmir | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default async function Page({ searchParams }: { searchParams: Promise<{ il?: string | string[] }> }) {
  const city = venueCity((await searchParams).il);
  return <WorkplaceDirectory key={city} initialCity={city} view="work" title={title} />;
}
