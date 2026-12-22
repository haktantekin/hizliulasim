import { getMetroSnapshot } from '@/services/metro';
import { publicEquipment } from '@/lib/metroEquipmentPage';
import { groups, parseEquipment, type EquipmentReport } from '@/lib/equipment';

export async function GET() {
  const results = await Promise.allSettled(
    groups.map(async (group) => {
      const res = await fetch(
        'https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetFaultyEquipmentDetails',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ EquipmentGroupName: group }),
          cache: 'no-store',
          signal: AbortSignal.timeout(3000),
        },
      );
      if (!res.ok) throw Error('Metro servisi yanıt vermedi');
      return parseEquipment(await res.json(), group);
    }),
  );
  const usedPage: string[] = [];
  if (results.some((r) => r.status === 'rejected')) {
    try {
      const [response, snapshot] = await Promise.all([
        fetch('https://www.metro.istanbul/SeferDurumlari/Ariza', {
          cache: 'no-store',
          signal: AbortSignal.timeout(6500),
        }),
        getMetroSnapshot(),
      ]);
      if (response.ok) {
        const html = await response.text();
        for (const [i, group] of groups.entries()) {
          if (results[i].status === 'fulfilled') continue;
          try {
            results[i] = { status: 'fulfilled', value: publicEquipment(html, snapshot.stations, group) };
            usedPage.push(group);
          } catch {
            /* Keep this group unavailable if the public table changed. */
          }
        }
      }
    } catch {
      /* Return any successful direct queries. */
    }
  }
  const report: EquipmentReport = {
    items: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    checked: new Date().toISOString(),
    unavailable: groups.filter((_, i) => results[i].status === 'rejected'),
  };
  const failed = report.unavailable.length === groups.length;
  return Response.json(
    { ...report, usedPage },
    {
      status: failed ? 503 : 200,
      headers: {
        'Cache-Control': failed ? 'no-store' : 'public, max-age=30, s-maxage=120',
      },
    },
  );
}
