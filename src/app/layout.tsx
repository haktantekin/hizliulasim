import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import '../styles/globals.css';
import QueryProvider from '../components/prodivers/QueryProvider';
import ReduxProvider from '../components/providers/ReduxProvider';
import { DrawerProvider } from '../components/providers/DrawerProvider';
import BottomBar from '../components/ui/BottomBar';
import Footer from '../components/ui/Footer';
import Header from '../components/ui/Header';
import Script from "next/script";
import CookieBanner from '../components/ui/CookieBanner';
import AnonymousPageView from '../components/analytics/AnonymousPageView';
import { getAnonymousAnalyticsSecret } from '../lib/anonymousAnalyticsSecret';
import IettAlertBar from '../components/iett/IettAlertBar';
import { getCachedIettAlertBarAlerts } from '../services/iett-alert-bar-cache';
import { analyticsConsentKey, googleAnalyticsId } from '../lib/googleAnalytics';
import { liveJourneyViewPath } from '../lib/transit/live-journey';

const outfit = Outfit({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL('https://hizliulasim.com'),
  title: {
    default: 'Hızlı Ulaşım - Ulaşım Rehberi, Rota Planlama ve Gezi Önerileri',
    template: '%s | Hızlı Ulaşım',
  },
  description: 'Türkiye\'nin en kapsamlı ulaşım rehberi. Toplu taşıma bilgileri, rota planlama, gezilecek yerler, blog yazıları ve şehir yaşamı hakkında güncel bilgiler.',
  keywords: ['ulaşım', 'toplu taşıma', 'rota planlama', 'harita', 'gezi rehberi', 'İstanbul ulaşım', 'otobüs saatleri', 'metro hatları', 'gezilecek yerler'],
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
    description: 'Türkiye\'nin en kapsamlı ulaşım rehberi. Toplu taşıma, rota planlama ve gezi önerileri.',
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

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialIettAlerts = await getCachedIettAlertBarAlerts();

  return (
    <html lang="tr">
      <head>
        <meta name="msvalidate.01" content="9D75C96845A12DF982910AEDB25C3C4B" />
        <meta name="business-profile-verification" content="sWuWvy0QoTfmEcX1-O5ECGQRUliMccUFeQz9KO6Cfjs" />

        {/* Preconnect to external domains */}
        <link rel="dns-prefetch" href="https://cms.hizliulasim.com" />
        <link rel="dns-prefetch" href="https://maps.googleapis.com" />

        {/* RSS Feed */}
        <link rel="alternate" type="application/rss+xml" title="Hızlı Ulaşım Blog RSS" href="/feed.xml" />
      </head>
      <body className={outfit.className}>
        <Script
          id="consent-mode-defaults"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              if (window.location.pathname === '${liveJourneyViewPath}') window['ga-disable-${googleAnalyticsId}'] = true;
              window.dataLayer = window.dataLayer || [];
              window.gtag = window.gtag || function(){window.dataLayer.push(arguments);};
              window.gtag('consent', 'default', {
                'ad_storage': 'denied',
                'ad_user_data': 'denied',
                'ad_personalization': 'denied',
                'analytics_storage': 'denied',
                'functionality_storage': 'denied',
                'personalization_storage': 'denied',
                'security_storage': 'granted'
              });
              try {
                if (window.localStorage.getItem('${analyticsConsentKey}') === 'accepted') {
                  window.gtag('consent', 'update', { analytics_storage: 'granted' });
                }
              } catch {}
            `,
          }}
        />

        <ReduxProvider>
          <QueryProvider>
            <DrawerProvider>
            <div data-site-chrome className="contents">
              <IettAlertBar initialAlerts={initialIettAlerts} />
              <Header />
            </div>
            <div data-site-content className="min-h-screen">
              {children}
            </div>
            <div data-site-chrome className="contents">
              <Footer />
              {/* Spacer to avoid BottomBar overlaying the footer */}
              <div aria-hidden className="h-16" />
            </div>
            <BottomBar />
            <CookieBanner />
            {getAnonymousAnalyticsSecret() && <AnonymousPageView />}
            </DrawerProvider>
          </QueryProvider>
        </ReduxProvider>
      </body>
    </html>
  );
}
