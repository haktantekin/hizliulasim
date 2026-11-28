import { metroJson } from '@/services/metro';

export function GET() {
  return metroJson(snapshot => snapshot.groups, 'Hat grupları alınamadı');
}
