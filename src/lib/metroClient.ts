const ROUTES = {
  lines: '/api/metro',
  groups: '/api/metro/gruplar',
  stations: '/api/metro/istasyonlar',
  announcements: '/api/metro/duyurular',
};

export async function fetchMetroClientList<T>(
  dataset: keyof typeof ROUTES, scope?: number | 'general', fetchImpl: typeof fetch = fetch,
): Promise<T[]> {
  let url = ROUTES[dataset];
  if ((dataset === 'stations' || dataset === 'announcements') && typeof scope === 'number') {
    if (!Number.isSafeInteger(scope) || scope < 1) throw new Error('Geçersiz Metro İstanbul hat kimliği.');
    url += `?hatId=${scope}`;
  } else if (dataset === 'announcements' && scope === 'general') {
    url += '?scope=general';
  }
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`Metro İstanbul HTTP ${response.status}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || ((dataset === 'lines' || dataset === 'groups') && !rows.length)) {
    throw new Error('Metro İstanbul verisi alınamadı.');
  }
  return rows;
}
