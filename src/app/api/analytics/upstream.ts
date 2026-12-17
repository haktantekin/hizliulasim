export const defaultAnalyticsApi = process.env.NEXT_PUBLIC_WP_API_URL?.trim() ?? 'https://cms.hizliulasim.com/wp-json';

export function getAnalyticsUpstream(wpApi: string, event: string): URL | null {
  if (!URL.canParse(wpApi)) return null;

  const upstream = new URL(wpApi);
  const apiRoot = upstream.pathname.replace(/\/wp\/v2\/?$/u, '').replace(/\/$/u, '');
  if (upstream.protocol !== 'https:' || upstream.username || upstream.password || upstream.search || upstream.hash
    || !apiRoot.endsWith('/wp-json')) {
    return null;
  }

  upstream.pathname = `${apiRoot}/hizliulasim/v1/analytics/${event}`;
  return upstream;
}
