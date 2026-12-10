import { liveJourneyViewPath } from './transit/live-journey';

const googleAnalyticsId = 'G-XJ33LRDG0G';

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
      const { hostname, origin, pathname } = window.location;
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

      // Expire GA cookies left by the previous opt-in setup.
      try {
        const cookies = document.cookie.split(';');
        for (const name of ['_ga', '_ga_' + measurementId.slice(2)]) {
          if (!cookies.some((cookie) => cookie.trimStart().startsWith(name + '='))) continue;
          const expired = name + '=; Max-Age=0; Path=/';
          document.cookie = expired;
          document.cookie = expired + '; Domain=' + hostname;
          if (hostname.endsWith('.hizliulasim.com')) {
            document.cookie = expired + '; Domain=hizliulasim.com';
          }
        }
      } catch {
        // Analytics storage is denied even when cookie access is blocked.
      }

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
