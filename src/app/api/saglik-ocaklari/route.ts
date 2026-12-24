import snapshot from '@/data/health-centers.snapshot.json';

export const dynamic = 'force-static';

export function GET() {
  return Response.json(snapshot);
}
