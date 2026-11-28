import { metroJson } from '@/services/metro';

export function GET() {
  return metroJson(snapshot => snapshot.announcements, 'Duyuru bilgileri alınamadı');
}
