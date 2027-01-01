import { networkStatus } from '../../../../lib/iett-static/network-service.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(networkStatus(), { headers: { 'Cache-Control': 'no-store' } });
}
