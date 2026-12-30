import { mapResource } from '@/lib/maps/istanbul-archive';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ parts: string[] }> }) {
  const { parts } = await context.params;
  return mapResource(parts, request.headers.get('range'));
}
