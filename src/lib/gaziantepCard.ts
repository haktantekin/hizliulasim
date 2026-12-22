export type CardPoint = { name: string; detail: string; lat: number; lng: number };
export type Fare = { category: string; label: string; prices: (string | number | null)[] };

export function kioskPoints(raw: unknown): CardPoint[] {
  const response = raw as { success: boolean; data: string };
  if (!response?.success) throw Error('Dolum noktaları alınamadı');
  const data = JSON.parse(response.data);
  if (Number(data?.result?.code) !== 0 || !Array.isArray(data.kioskList))
    throw Error('Dolum noktaları geçersiz');
  const result = new Map<string, CardPoint>();
  for (const item of data.kioskList) {
    const lat = Number(item.lat),
      lng = Number(item.lng);
    if (!(lat > 36 && lat < 38 && lng > 36 && lng < 39) || !item.title || !item.address) continue;
    result.set(lat + ',' + lng, {
      name: String(item.title),
      detail: [item.district, item.address].filter(Boolean).join(' · '),
      lat,
      lng,
    });
  }
  if (!result.size) throw Error('Dolum noktası yok');
  return [...result.values()].sort((a, b) => a.detail.localeCompare(b.detail, 'tr'));
}

export function cardFares(raw: unknown): Fare[] {
  const response = raw as { success: boolean; data: Record<string, unknown>[] };
  if (!response?.success || !Array.isArray(response.data)) throw Error('Ücret listesi geçersiz');
  let category = '';
  const result: Fare[] = [];
  for (const item of response.data) {
    if (typeof item.type !== 'string') throw Error('Eksik tarife adı');
    const label = item.type.replace(/<[^>]*>/g, '').trim();
    if (/^<strong>/i.test(item.type)) {
      category = label;
      continue;
    }
    const prices = [item.full, item.half, item.student].map((v) =>
      typeof v === 'number' || typeof v === 'string' ? v : null,
    );
    if (!category || !label || prices.every((v) => v === null)) throw Error('Eksik tarife');
    result.push({ category, label, prices });
  }
  if (!result.length) throw Error('Tarife yok');
  return result;
}
