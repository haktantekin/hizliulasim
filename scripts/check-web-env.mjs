// Only report missing names. Secrets are never printed or saved to the checkout.
export const webKeys = [
  'STOP_ALERT_VAPID_PRIVATE_KEY', 'STOP_ALERT_VAPID_PUBLIC_KEY', 'CRON_SECRET',
  'HU_APPLE_TEAM_ID', 'HU_APPLE_CLIENT_ID', 'HU_APPLE_KEY_ID', 'HU_APPLE_BRIDGE_SECRET',
  'HU_APPLE_TOKEN_KEY', 'HU_APPLE_PRIVATE_KEY', 'MAPBOX_PUBLIC_ACCESS_TOKEN',
  'EGO_STATIC_BASE_URL', 'NEXT_PUBLIC_GOOGLE_MAPS_JS_KEY', 'NEXT_PUBLIC_GOOGLE_3D_MAP_ID',
  'TOILETS_CMS_URL', 'NEXT_PUBLIC_GOOGLE_CLIENT_ID', 'GOOGLE_AUTH_BRIDGE_SECRET',
  'IETT_STATIC_BASE_URL', 'TRANSIT_DATA_BASE_URL', 'INDEXNOW_KEY', 'REVALIDATION_SECRET',
  'NEXT_PUBLIC_SITE_URL', 'OPENCHARGEMAP_API_KEY', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER',
  'SMTP_PASS', 'CONTACT_TO', 'NEXT_PUBLIC_CMS_URL', 'NEXT_PUBLIC_WP_API_URL', 'NEXT_PUBLIC_GOOGLE_KEY',
];

export function checkWebEnv(env) {
  const missing = webKeys.filter(key => !env[key]?.trim());
  if (missing.length) throw new Error('Eksik değişkenler — ' + missing.join(', '));
  if (new URL(env.NEXT_PUBLIC_SITE_URL).origin !== 'https://hizliulasim.com'
    || new URL(env.NEXT_PUBLIC_WP_API_URL).origin !== 'https://cms.hizliulasim.com') {
    throw new Error('Beklenmeyen yayın adresi');
  }
}

if (process.argv[2] === '--check-web-env') {
  try {
    checkWebEnv(process.env);
    console.log('Gerekli ayarlar mevcut: ' + webKeys.length);
  } catch (error) {
    console.error(error.message.startsWith('Eksik') ? error.message : 'Yayın adreslerini kontrol edin.');
    process.exitCode = 1;
  }
}
