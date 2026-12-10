import { liveJourneyViewPath } from './transit/live-journey';

export const googleAnalyticsId = 'G-XJ33LRDG0G';
export const analyticsConsentKey = 'analytics_consent';

export const googleAnalyticsBootstrap = String.raw`
  (() => {
    const measurementId = '${googleAnalyticsId}';
    const tagId = 'google-analytics-tag';
    const privatePath = '${liveJourneyViewPath}';
    const disableKey = 'ga-disable-' + measurementId;
    const normalizePath = (path) => path.replace(/\/+$/, '');
    let disabledForPrivateRoute = false;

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
    window.syncGoogleAnalyticsRoute = () => {
      const { origin, pathname } = window.location;
      if (normalizePath(pathname) === privatePath) {
        if (!window[disableKey]) {
          window[disableKey] = true;
          disabledForPrivateRoute = true;
        }
        return;
      }
      if (disabledForPrivateRoute) {
        window[disableKey] = false;
        disabledForPrivateRoute = false;
      }
      if (${process.env.NODE_ENV !== 'production'} || window[disableKey] || document.getElementById(tagId)) return;

      try {
        if (window.localStorage.getItem('${analyticsConsentKey}') === 'accepted') {
          gtag('consent', 'update', { analytics_storage: 'granted' });
        }
      } catch {}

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
    window.syncGoogleAnalyticsRoute();
  })();
`;
