import { metroJson } from '@/services/metro';

export function GET(request: Request) {
  const hatId = new URL(request.url).searchParams.get('hatId');
  if (!hatId) return metroJson(snapshot => snapshot.stations, 'İstasyon bilgileri alınamadı');

  const id = Number(hatId);
  if (!/^\d+$/.test(hatId) || !Number.isSafeInteger(id) || id < 1) {
    return Response.json({ error: 'Geçersiz hat kimliği' }, { status: 400 });
  }
  return metroJson(snapshot => snapshot.stations.filter(station => station.LineId === id), 'İstasyon bilgileri alınamadı');
}
