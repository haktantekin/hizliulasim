import type { Metadata } from 'next';
import WorkplaceDirectory from '@/components/maps/WorkplaceDirectory';
import { canonicalMetadata } from '@/lib/seoMetadata';
import { venuePaths } from '@/lib/workplaces';

const title = 'Yakınımdaki Kafeler';
const description =
  'İstanbul’da yakınındaki kafeleri haritada bul. İlçeye, Wi-Fi bilgisine ve çalışma saatlerine göre filtrele, konumundan yol tarifi al.';
const path = venuePaths.cafes;

export const metadata: Metadata = {
  ...canonicalMetadata(path),
  title: title + ' | İstanbul',
  description,
  openGraph: { title: title + ' | İstanbul | Hızlı Ulaşım', description, url: path, type: 'website' },
};

export default function Page() {
  return <WorkplaceDirectory view="cafes" title={title} />;
}
