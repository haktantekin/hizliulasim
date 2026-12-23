import { catalog } from '@/services/regional';
import { isOperator } from '@/lib/regional';
import { unstable_cache } from 'next/cache';
import backup from '@/data/kayseri-fallback.json';
import { kayseri, kubis, kayseriLine, manisa, trabzon, tekirdag } from '@/services/operatorLines';
const saved = new Map(Object.entries(backup.lines));
const freshBackup = () => Date.now() - Date.parse(backup.date) < 7 * 86400000;
const lookup = unstable_cache(kayseri, ['kayseri-public-search-v1'], { revalidate: 1800 });
const timetable = unstable_cache(
  async (code: string) => {
    const directions = await kayseriLine(code);
    if (!directions.length) throw Error('Empty timetable');
    return { directions, checked: new Date().toISOString().slice(0, 10) };
  },
  ['kayseri-public-timetable-v1'],
  { revalidate: 1800 },
);
const missing = () => new Response(null, { status: 404 });
export async function GET(_: Request, { params }: { params: Promise<{ city: string; line: string }> }) {
  const { city, line } = await params;
  const headers = { 'Cache-Control': 'public, max-age=300, s-maxage=1800, stale-while-revalidate=1800' };
  try {
    if (city === 'kayseri' && !line.startsWith('hat-') && /^[a-z0-9-]{2,6}$/i.test(line) && /\d/.test(line)) {
      try {
        return Response.json({ items: await lookup(line) }, { headers });
      } catch {
        const hits = await kubis(line).catch(() => null);
        const items = hits || [];
        if (freshBackup())
          for (const [id, row] of saved) {
            if (id.startsWith(line) && !items.some((h) => h.id === id))
              items.unshift({
                id,
                name: id + ' · ' + row.name,
                detail: 'Arşiv',
                url:
                  'https://www.kayseriulasim.com/OtobusTramvayHatlariHatDetay/HatDetay/' +
                  id +
                  '/?HAT_TURU=bus&HAT_YON=DEPARTURE',
              });
          }
        if (!hits && !items.length) throw Error('Directory unavailable');
        return Response.json(
          { items, limited: true },
          { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } },
        );
      }
    }
    if (city === 'kayseri' && /^hat-[a-z0-9-]{2,6}$/i.test(line)) {
      const code = line.slice(4);
      try {
        const { directions, checked } = await timetable(code);
        const previousCheck = checked !== new Date().toISOString().slice(0, 10) ? checked : undefined;
        return Response.json({ directions, previousCheck }, { headers });
      } catch {
        const row = saved.get(code);
        if (!row || !freshBackup()) throw Error('Timetable unavailable');
        return Response.json(
          { directions: row.directions, previousCheck: backup.date },
          { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } },
        );
      }
    }
    if (!isOperator(city) || !/^[a-zA-Z0-9-]{1,80}$/.test(line)) return missing();
    const dir = await catalog(city);
    const entry = dir.groups.flatMap((g) => g.items ?? []).find((x) => x.id === line);
    if (!entry) return missing();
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
