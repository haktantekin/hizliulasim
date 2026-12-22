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
          signal: AbortSignal.timeout(6500),
        },
      );
      if (!res.ok) throw Error('Metro servisi yanıt vermedi');
      return parseEquipment(await res.json(), group);
    }),
  );
  const report: EquipmentReport = {
    items: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    checked: new Date().toISOString(),
    unavailable: groups.filter((_, i) => results[i].status === 'rejected'),
  };
  const failed = report.unavailable.length === groups.length;
  return Response.json(report, {
    status: failed ? 503 : 200,
    headers: {
      'Cache-Control': failed ? 'no-store' : 'public, max-age=30, s-maxage=120',
    },
  });
}
