export type EshotVehicle = {
  id: string;
  lat: number;
  lng: number;
  direction: 0 | 1 | null;
};

export type EshotLiveResponse = {
  vehicles: EshotVehicle[];
  updatedAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function coordinate(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  const text = value.trim();
  return /^-?\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : NaN;
}

export function parseEshotVehicles(payload: unknown): EshotVehicle[] {
  if (!isRecord(payload) || !Array.isArray(payload.HatOtobusKonumlari)
    || (payload.HataVarMi !== undefined && payload.HataVarMi !== false)
    || (typeof payload.HataMesaj === 'string' && payload.HataMesaj.trim() !== '')) {
    throw new Error('ESHOT canlı konum yanıtı geçersiz.');
  }

  const vehicles = new Map<string, EshotVehicle>();
  for (const row of payload.HatOtobusKonumlari) {
    if (!isRecord(row)) continue;
    const rawId = row.OtobusId;
    const id = typeof rawId === 'string' && /^\d+$/.test(rawId) ? Number(rawId) : rawId;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) continue;

    // The provider sends latitude in KoorX and longitude in KoorY, often using a decimal comma.
    const lat = coordinate(row.KoorX);
    const lng = coordinate(row.KoorY);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180
      || (lat === 0 && lng === 0)) continue;

    const rawDirection = row.Yon;
    let direction: EshotVehicle['direction'] = null;
    if (rawDirection === 0 || rawDirection === '0') direction = 0;
    if (rawDirection === 1 || rawDirection === '1') direction = 1;
    vehicles.set(String(id), { id: String(id), lat, lng, direction });
  }

  if (payload.HatOtobusKonumlari.length > 0 && vehicles.size === 0) {
    throw new Error('ESHOT canlı konum yanıtında geçerli araç yok.');
  }
  return [...vehicles.values()];
}
