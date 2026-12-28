import { Suspense } from 'react';
import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import '../styles/globals.css';
import StopAlerts from '@/components/transit/StopAlerts';
import QueryProvider from '../components/prodivers/QueryProvider';
import ReduxProvider from '../components/providers/ReduxProvider';
import { DrawerProvider } from '../components/providers/DrawerProvider';
import BottomBar from '../components/ui/BottomBar';
import Assistant from '../components/assistant/Assistant';
import CookieBanner from '../components/ui/CookieBanner';
import Footer from '../components/ui/Footer';
import Header from '../components/ui/Header';
import MobileDownloadBanner, { AppleAppBanner } from '../components/ui/MobileDownloadBanner';
import AnonymousPageView from '../components/analytics/AnonymousPageView';
import LiveActivity from '../components/analytics/LiveActivity';
import AggregateActivity from '../components/analytics/AggregateActivity';
import { getAnonymousAnalyticsSecret } from '../lib/anonymousAnalyticsSecret';
import IettAlertBar from '../components/iett/IettAlertBar';
import { getCachedIettAlertBarAlerts } from '../services/iett-alert-bar-cache';

// Avoid fetching distinct deployment-tagged and bare URLs for the same font.
const outfit = Outfit({ subsets: ["latin"], display: "swap", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL('https://hizliulasim.com'),
  title: {
    default: 'Hızlı Ulaşım - Ulaşım Rehberi, Rota Planlama ve Gezi Önerileri',
    template: '%s | Hızlı Ulaşım',
  },
  description: 'Hızlı Ulaşım ile rotanızı planlayın. Toplu taşıma bilgileri, rota planlama, gezilecek yerler, blog yazıları ve şehir yaşamı hakkında güncel bilgiler.',
  authors: [{ name: 'Hızlı Ulaşım' }],
  creator: 'Hızlı Ulaşım',
  publisher: 'Hızlı Ulaşım',
  applicationName: 'Hızlı Ulaşım',
  manifest: '/manifest.webmanifest',
  other: { 'google-adsense-account': 'ca-pub-2206148989585201' },
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon-16x16.png', type: 'image/png', sizes: '16x16' },
      { url: '/favicon-32x32.png', type: 'image/png', sizes: '32x32' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180' },
    ],
  },
  openGraph: {
    title: 'Hızlı Ulaşım - Ulaşım Rehberi ve Rota Planlama',
    description: 'Hızlı Ulaşım ile rotanızı planlayın. Toplu taşıma, rota planlama ve gezi önerileri.',
    url: 'https://hizliulasim.com',
    siteName: 'Hızlı Ulaşım',
    locale: 'tr_TR',
    type: 'website',
    images: [
      {
        url: '/android-chrome-512x512.png',
        width: 512,
        height: 512,
        alt: 'Hızlı Ulaşım',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Hızlı Ulaşım',
    description: 'Ulaşım rehberi, rota planlama ve gezi önerileri',
  },
};

export const viewport: Viewport = {
  themeColor: '#272445',
};

async function CurrentAlerts() {
  const initialAlerts = await getCachedIettAlertBarAlerts().catch(() => []);
  return <IettAlertBar initialAlerts={initialAlerts} />;
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const analyticsEnabled = Boolean(getAnonymousAnalyticsSecret());
  return (
    <html lang="tr">
      <head>
        <AppleAppBanner />
        <meta name="msvalidate.01" content="9D75C96845A12DF982910AEDB25C3C4B" />
        <meta name="business-profile-verification" content="sWuWvy0QoTfmEcX1-O5ECGQRUliMccUFeQz9KO6Cfjs" />

        {/* Preconnect to external domains */}
        <link rel="dns-prefetch" href="https://cms.hizliulasim.com" />
        <link rel="dns-prefetch" href="https://maps.googleapis.com" />
        <meta name="yandex-verification" content="d82584cb5c928915" />

        {/* RSS Feed */}
        <link rel="describedby" type="text/plain" href="/llms.txt" />
        <link rel="alternate" type="application/rss+xml" title="Hızlı Ulaşım Blog RSS" href="/feed.xml" />
      </head>
      <body className={outfit.className}>
        <ReduxProvider>
          <QueryProvider>
            <DrawerProvider>
            <div data-site-chrome className="contents">
              <MobileDownloadBanner />
              <div data-site-alerts>
                <Suspense fallback={<div aria-hidden="true" className="h-[37px] bg-brand-dark-blue" />}>
                  <CurrentAlerts />
                </Suspense>
              </div>
              <Header />
            </div>
            <div data-site-content className="min-h-screen">
              <CookieBanner activityEnabled={analyticsEnabled}>
                {analyticsEnabled && <><LiveActivity /><AggregateActivity /></>}
                {children}
              </CookieBanner>
            </div>
            <div data-site-chrome className="contents">
              <Footer />
              {/* Spacer to avoid BottomBar overlaying the footer */}
              <div aria-hidden className="h-16" />
            </div>
            <BottomBar />
            <StopAlerts />
            <Assistant analytics={analyticsEnabled} />
            {analyticsEnabled && <AnonymousPageView />}
            </DrawerProvider>
          </QueryProvider>
        </ReduxProvider>
      </body>
    </html>
  );
}
