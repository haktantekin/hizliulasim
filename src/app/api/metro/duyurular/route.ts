import { selectMetroAnnouncements } from '@/lib/metroAnnouncements';
import { metroJson } from '@/services/metro';

export function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const lineId = searchParams.get('hatId');
  const scope = searchParams.get('scope');
  const id = Number(lineId);
  if ((scope !== null && (scope !== 'general' || lineId !== null))
    || (lineId !== null && (!/^\d+$/.test(lineId) || !Number.isSafeInteger(id) || id < 1))) {
    return Response.json({ error: 'Geçersiz duyuru filtresi' }, { status: 400 });
  }
  return metroJson(snapshot => {
    if (lineId === null && scope === null) return snapshot.announcements;
    return selectMetroAnnouncements(snapshot.announcements, snapshot.lines, scope === 'general' ? 'general' : id);
  }, 'Duyuru bilgileri alınamadı');
}
