import type { Metadata } from 'next';
import { fetchPageSeoBySlug } from '@/services/wordpress';
import { canonicalMetadata } from '@/lib/seoMetadata';

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPageSeoBySlug('harita');
  return {
    ...canonicalMetadata('/harita'),
    title: seo?.title?.replace(/\s*[-–—|]\s*Hızlı Ulaşım\s*$/u, '') || 'Ulaşım Haritası',
    description: seo?.description || 'Araba, yürüyüş, bisiklet ve toplu taşıma seçeneklerini harita üzerinde inceleyin. Gideceğiniz noktaya uygun ulaşım biçimini seçin.',
    openGraph: seo?.ogImages ? { images: seo.ogImages.map(i => ({ url: i.url, width: i.width, height: i.height, alt: i.alt })) } : undefined,
    robots: seo?.robots ? { index: seo.robots.index, follow: seo.robots.follow } : undefined,
  };
}

export default function HaritaLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
