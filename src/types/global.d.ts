interface Window {
  syncGoogleAnalyticsRoute?: () => void;
  setGoogleAnalyticsConsent?: (choice: import('../lib/googleAnalytics').AnalyticsConsent | null) => void;
}
