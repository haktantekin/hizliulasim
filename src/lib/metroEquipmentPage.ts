import type { Equipment, EquipmentGroup } from './equipment.ts';

type Station = { Id: number; LineId: number; LineName: string; Description: string };
const reasons = new Map([
  ['Ariza', 'Arıza'],
  ['Revizyon', 'Revizyon'],
  ['Calistirilmiyor', 'Çalıştırılmıyor'],
]);

// Metro's public HTML carries both IDs as table-row attributes. Never join by partial names.
export function publicEquipment(html: string, stations: Station[], group: EquipmentGroup): Equipment[] {
  const code = group === 'Asansör' ? 'ASANSOR' : 'YURMERDVEN';
  const tables = html.split('<table');
  const table = tables.find((part) => part.split('>', 1)[0].includes('id="ariza_' + code + '"'));
  if (!table || !table.includes('</table>')) throw Error('Ekipman tablosu bulunamadı');
  const byKey = new Map(stations.map((s) => [s.LineName + ':' + s.Id, s]));
  const items: Equipment[] = [];
  for (const [tag] of table.split('</table>', 1)[0].matchAll(/<tr\b[^>]*>/gi)) {
    if (!tag.includes('data-arizaneden=')) continue;
    const attrs = new Map([...tag.matchAll(/data-([a-z]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const station = byKey.get(attrs.get('hatid') + ':' + attrs.get('istasyonid'));
    const reason = reasons.get(attrs.get('arizaneden') ?? '');
    if (!station || !reason || attrs.get('refekipman') !== code) continue;
    items.push({
      group,
      station: station.Description,
      stationId: station.Id,
      line: station.LineName,
      lineId: station.LineId,
      reason,
    });
  }
  if (!items.length) throw Error('Doğrulanmış kayıt yok');
  return items;
}
