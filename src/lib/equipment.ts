export const groups = ['Asansör', 'Yürüyen Merdiven'] as const;
export type EquipmentGroup = (typeof groups)[number];
export type Equipment = {
  lineId: number;
  line: string;
  stationId: number;
  station: string;
  group: EquipmentGroup;
  reason: string;
};
export type EquipmentReport = { items: Equipment[]; checked: string; unavailable: EquipmentGroup[] };

export function parseEquipment(raw: unknown, group: EquipmentGroup): Equipment[] {
  const payload = raw as { Success?: boolean; Data?: { Equipments?: Record<string, unknown>[] }[] };
  const items = payload?.Data?.[0]?.Equipments;
  if (!payload?.Success || !Array.isArray(items)) throw Error('Ekipman listesi alınamadı');
  return items.map((row) => {
    const { LineId, StationId, StationName, LineName, Type } = row;
    if (
      row.Group !== group ||
      typeof LineId !== 'number' ||
      typeof StationId !== 'number' ||
      typeof StationName !== 'string' ||
      typeof LineName !== 'string' ||
      typeof Type !== 'string'
    ) {
      throw Error('Ekipman kaydı okunamadı');
    }
    return {
      lineId: LineId,
      line: LineName,
      stationId: StationId,
      station: StationName,
      group,
      reason: Type,
    };
  });
}

export function equipmentLabels(items: Equipment[]) {
  return [...new Set(items.map((item) => item.group + ' · ' + item.reason))];
}
