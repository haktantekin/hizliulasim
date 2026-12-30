import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import OrtakoyPage from './OrtakoyPage';

export const metadata: Metadata = {
  title: 'Ortaköy 3B Haritası | 22 Otobüs Hattı',
  robots: { index: false, follow: false },
};
export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <OrtakoyPage />;
}
