import type { Metadata } from 'next';
import WorkplaceDirectory from '@/components/maps/WorkplaceDirectory';
import { canonicalMetadata } from '@/lib/seoMetadata';
import { venuePaths } from '@/lib/workplaces';

const title = 'Çalışılabilecek Mekanlar';
const description =
  'İstanbul’da kütüphaneleri, ortak çalışma alanlarını ve laptop kullanımına uygun kafeleri keşfet. Konumuna göre sırala ve yol tarifi al.';
const path = venuePaths.work;

export const metadata: Metadata = {
  ...canonicalMetadata(path),
  title: title + ' | İstanbul',
  description,
  openGraph: { title: title + ' | İstanbul | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function Page() {
  return <WorkplaceDirectory view="work" title={title} />;
}
