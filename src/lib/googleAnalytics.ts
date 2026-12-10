import { liveJourneyViewPath } from './transit/live-journey';

const googleAnalyticsId = 'G-XJ33LRDG0G';
export const analyticsConsentKey = 'analytics_consent';
export type AnalyticsConsent = 'accepted' | 'rejected';

export const googleAnalyticsBootstrap = String.raw`
  (() => {
    const measurementId = '${googleAnalyticsId}';
    const tagId = 'google-analytics-tag';
    const privatePath = '${liveJourneyViewPath}';
    const disableKey = 'ga-disable-' + measurementId;
    const normalizePath = (path) => path.replace(/\/+$/, '');
    let disabledBySite = false;
    let analyticsGranted = false;
    let consent = null;
    try {
      consent = window.localStorage.getItem('${analyticsConsentKey}');
    } catch {
      // No accessible saved choice means the tag stays blocked.
    }

    window.dataLayer = window.dataLayer || [];
    const gtag = window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      functionality_storage: 'denied',
      personalization_storage: 'denied',
      security_storage: 'granted'
    });

    function clearAnalyticsCookies() {
      const { hostname } = window.location;
      try {
        for (const name of ['_ga', '_ga_' + measurementId.slice(2)]) {
          const expired = name + '=; Max-Age=0; Path=/';
          document.cookie = expired;
          document.cookie = expired + '; Domain=' + hostname;
          if (hostname.endsWith('.hizliulasim.com')) {
            document.cookie = expired + '; Domain=hizliulasim.com';
          }
        }
      } catch {
        // The opt-out still applies if the browser blocks cookie deletion.
      }
    }

    window.syncGoogleAnalyticsRoute = () => {
      const { origin, pathname } = window.location;
      const allowed = consent === 'accepted' && normalizePath(pathname) !== privatePath;
      if (!allowed) {
        if (!window[disableKey]) {
          window[disableKey] = true;
          disabledBySite = true;
        }
        if (analyticsGranted) {
          analyticsGranted = false;
          gtag('consent', 'update', { analytics_storage: 'denied' });
        }
        return;
      }
      if (disabledBySite) {
        window[disableKey] = false;
        disabledBySite = false;
      }
      if (${process.env.NODE_ENV !== 'production'} || window[disableKey]) return;

      if (!analyticsGranted) {
        analyticsGranted = true;
        gtag('consent', 'update', { analytics_storage: 'granted' });
      }
      if (document.getElementById(tagId)) return;

      const plannerPath = '/yol-tarifi';
      const referrer = document.referrer ? new URL(document.referrer) : null;
      const parameters = {};
      if (normalizePath(pathname) === plannerPath) {
        parameters.page_location = origin + plannerPath;
        parameters.page_path = plannerPath;
      }
      if (referrer?.origin === origin && normalizePath(referrer.pathname) === plannerPath) {
        parameters.page_referrer = origin + plannerPath;
      }

      gtag('js', new Date());
      gtag('config', measurementId, parameters);
      const tag = document.createElement('script');
      tag.id = tagId;
      tag.async = true;
      tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
      document.head.appendChild(tag);
    };
    window.setGoogleAnalyticsConsent = (choice) => {
      const revoked = consent === 'accepted' && choice !== 'accepted';
      consent = choice;
      window.syncGoogleAnalyticsRoute();
      if (choice === 'rejected' || revoked) clearAnalyticsCookies();
    };
    window.setGoogleAnalyticsConsent(consent);
  })();
`;
