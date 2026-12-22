import { getSections } from '@/services/regional';
export async function GET(_: Request, { params }: { params: Promise<{ city: string }> }) {
  const sections = await getSections((await params).city);
  if (!sections.length) return new Response(null, { status: 404 });
  return Response.json(sections, {
    headers: { 'Cache-Control': 'public, max-age=600, s-maxage=3600, stale-while-revalidate=7200' },
  });
}
