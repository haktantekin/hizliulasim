import { groups, parseEquipment, type EquipmentReport } from './equipment.ts';

export async function loadEquipment(
  signal: AbortSignal,
  send: typeof fetch = fetch,
): Promise<EquipmentReport> {
  // The open data service allows CORS. Never forward user identifiers, station selections or page URLs.
  const results = await Promise.allSettled(
    groups.map(async (group) => {
      const response = await send(
        'https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetFaultyEquipmentDetails',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ EquipmentGroupName: group }),
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.any([signal, AbortSignal.timeout(5500)]),
        },
      );
      if (!response.ok) throw Error('Ekipman servisi yanıt vermedi');
      return parseEquipment(await response.json(), group);
    }),
  );
  signal.throwIfAborted();
  const items = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  let unavailable = groups.filter((_, i) => results[i].status === 'rejected');
  let checked = new Date().toISOString();
  if (unavailable.length) {
    try {
      const res = await send('/api/metro/ekipman', { signal });
      if (res.ok) {
        const report: EquipmentReport = await res.json();
        const age = Date.now() - Date.parse(report.checked);
        if (
          age >= -60000 &&
          age < 600000 &&
          Array.isArray(report.items) &&
          Array.isArray(report.unavailable)
        ) {
          checked = report.checked;
          items.push(...report.items.filter((i) => unavailable.includes(i.group)));
          unavailable = unavailable.filter((group) => report.unavailable.includes(group));
        }
      }
    } catch {
      signal.throwIfAborted();
    }
  }
  if (unavailable.length === groups.length) throw Error('Ekipman bilgisi alınamadı');
  return { items, checked, unavailable };
}
