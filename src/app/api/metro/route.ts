import { metroJson } from '@/services/metro';

export function GET() {
  return metroJson(snapshot => snapshot.lines, 'Hat bilgileri alınamadı');
}
