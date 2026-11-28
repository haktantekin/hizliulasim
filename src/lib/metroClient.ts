const ROUTES = {
  lines: '/api/metro',
  groups: '/api/metro/gruplar',
  stations: '/api/metro/istasyonlar',
  announcements: '/api/metro/duyurular',
};

export async function fetchMetroClientList<T>(
  dataset: keyof typeof ROUTES, lineId?: number, fetchImpl: typeof fetch = fetch,
): Promise<T[]> {
  let url = ROUTES[dataset];
  if (dataset === 'stations' && lineId !== undefined) {
    if (!Number.isSafeInteger(lineId) || lineId < 1) throw new Error('Geçersiz Metro İstanbul hat kimliği.');
    url += `?hatId=${lineId}`;
  }
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`Metro İstanbul HTTP ${response.status}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || ((dataset === 'lines' || dataset === 'groups') && !rows.length)) {
    throw new Error('Metro İstanbul verisi alınamadı.');
  }
  return rows;
}
