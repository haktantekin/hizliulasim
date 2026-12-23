import { catalog } from '@/services/regional';
import { isOperator } from '@/lib/regional';
import { kayseri, kayseriLine, manisa, mersin, trabzon, tekirdag } from '@/services/operatorLines';
const missing = () => new Response(null, { status: 404 });
export async function GET(_: Request, { params }: { params: Promise<{ city: string; line: string }> }) {
  const { city, line } = await params;
  const headers = { 'Cache-Control': 'public, max-age=300, s-maxage=1800, stale-while-revalidate=1800' };
  try {
    if (city === 'kayseri' && !line.startsWith('hat-') && /^[a-z0-9-]{2,6}$/i.test(line) && /\d/.test(line)) {
      return Response.json({ items: await kayseri(line) }, { headers });
    }
    if (city === 'kayseri' && /^hat-[a-z0-9-]{2,6}$/i.test(line)) {
      const directions = await kayseriLine(line.slice(4));
      return directions.length ? Response.json({ directions }, { headers }) : missing();
    }
    if (!isOperator(city) || !/^[a-zA-Z0-9-]{1,80}$/.test(line)) return missing();
    const dir = await catalog(city);
    const entry = dir.groups.flatMap((g) => g.items ?? []).find((x) => x.id === line);
    if (!entry) return missing();
    if (city === 'mersin' && entry.variants) {
      const directions = await mersin(line, entry.variants);
      if (!directions.length) throw Error('Operator unavailable');
      return Response.json(
        { directions },
        { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } },
      );
    }
    if (entry.blocks?.length || entry.directions?.length)
      return Response.json({ blocks: entry.blocks, directions: entry.directions ?? [] }, { headers });
    if (city !== 'trabzon' && city !== 'tekirdag' && city !== 'manisa') return missing();
    const directions = (await { trabzon, tekirdag, manisa }[city](line)).filter(
      (d) => d.points.length || d.week.flat().length,
    );
    if (directions.length) return Response.json({ directions }, { headers });
  } catch {
    /* The public directory retains a link to the operator. */
  }
  return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
