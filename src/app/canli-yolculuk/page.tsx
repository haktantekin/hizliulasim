import type { Metadata } from 'next';
import TransitLiveJourneyViewer from '@/components/transit/TransitLiveJourneyViewer';

export const metadata: Metadata = {
  title: 'Canlı Yolculuk',
  description: 'Paylaşılan yolculuğun son konumunu ve kalan rotasını takip edin.',
  robots: { index: false, follow: false, nocache: true },
  openGraph: null,
  twitter: null,
};

export default function CanliYolculukPage() {
  return <main data-live-journey-screen><TransitLiveJourneyViewer /></main>;
}
