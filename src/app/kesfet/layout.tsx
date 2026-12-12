import type { Metadata } from 'next';
import { fetchPageSeoBySlug } from '@/services/wordpress';
import { canonicalMetadata } from '@/lib/seoMetadata';

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPageSeoBySlug('kesfet');
  return {
    ...canonicalMetadata('/kesfet'),
    title: seo?.title?.replace(/\s*[-–—|]\s*Hızlı Ulaşım\s*$/u, '') || 'Yakındaki Yerleri Keşfet',
    description: seo?.description || 'Yakınınızdaki otobüs duraklarını, metro istasyonlarını, otoparkları ve diğer yerleri kategoriye göre keşfedin.',
    openGraph: seo?.ogImages ? { images: seo.ogImages.map(i => ({ url: i.url, width: i.width, height: i.height, alt: i.alt })) } : undefined,
    robots: seo?.robots ? { index: seo.robots.index, follow: seo.robots.follow } : undefined,
  };
}

export default function KesfetLayout({ children }: { children: React.ReactNode }) {
  return children;
}
