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

// A failed group must stay distinguishable from an empty list of failures.
export function readCmsEquipment(input: unknown, now = Date.now()): EquipmentReport {
  const data = input as Partial<EquipmentReport> | null;
  const checked = data?.checked;
  const age = typeof checked === 'string' ? now - Date.parse(checked) : NaN;
  if (!checked || !Number.isFinite(age) || age < -60000 || age >= 360000 ||
      !Array.isArray(data?.items) || !Array.isArray(data.unavailable) ||
      !data.unavailable.every(g => groups.includes(g))) {
    throw Error('Ekipman yedeği geçersiz veya eski.');
  }
  const unavailable = data.unavailable;
  const items = data.items.map(({ group, line, lineId, station, stationId, reason }) => {
    if (!groups.includes(group) || unavailable.includes(group) ||
        !Number.isSafeInteger(lineId) || lineId < 1 || !Number.isSafeInteger(stationId) || stationId < 1 ||
        typeof line !== 'string' || !/^[A-Z0-9-]+$/.test(line) ||
        typeof station !== 'string' || !station.trim() || typeof reason !== 'string' || !reason.trim()) {
      throw Error('Ekipman kaydı geçersiz.');
    }
    return { group, line, lineId, station, stationId, reason };
  });
  return { checked, items, unavailable };
}

export function equipmentLabels(items: Equipment[]) {
  return [...new Set(items.map((item) => item.group + ' · ' + item.reason))];
}
