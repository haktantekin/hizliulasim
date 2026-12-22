import { catalog } from '@/services/regional';
import { kayseri, trabzon, tekirdag } from '@/services/operatorLines';
const missing = () => new Response(null, { status: 404 });
export async function GET(_: Request, { params }: { params: Promise<{ city: string; line: string }> }) {
  const { city, line } = await params;
  const headers = { 'Cache-Control': 'public, max-age=300, s-maxage=1800, stale-while-revalidate=1800' };
  try {
    if (city === 'kayseri' && /^[a-z0-9-]{2,6}$/i.test(line) && /\d/.test(line)) {
      return Response.json({ items: await kayseri(line) }, { headers });
    }
    if ((city !== 'trabzon' && city !== 'tekirdag') || !/^\d{1,5}$/.test(line)) return missing();
    const dir = await catalog(city);
    if (!dir.groups[0].items?.some((x) => x.id === line)) return missing();
    const directions = (await (city === 'trabzon' ? trabzon : tekirdag)(line)).filter(
      (d) => d.points.length || d.week.flat().length,
    );
    if (directions.length) return Response.json({ directions }, { headers });
  } catch {
    /* The public directory retains a link to the operator. */
  }
  return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
