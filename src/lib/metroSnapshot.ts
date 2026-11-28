import type { MetroAnnouncement, MetroLine, MetroRailwayGroup, MetroStation } from '../types/metro.ts';

export interface MetroSnapshot {
  fetchedAt: string;
  lines: MetroLine[];
  groups: MetroRailwayGroup[];
  stations: MetroStation[];
  announcements: MetroAnnouncement[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isLine(value: unknown): value is MetroLine {
  return isRecord(value) && isId(value.Id) && hasText(value.Name) && /^[A-Z0-9-]+$/.test(value.Name)
    && typeof value.IsActive === 'boolean';
}

function isGroup(value: unknown): value is MetroRailwayGroup {
  return isRecord(value) && hasText(value.Group) && hasText(value.Name)
    && isRecord(value.Lines) && Object.keys(value.Lines).length > 0;
}

function isStation(value: unknown): value is MetroStation {
  return isRecord(value) && isId(value.Id) && isId(value.LineId) && hasText(value.Name);
}

function isAnnouncement(value: unknown): value is MetroAnnouncement {
  return isRecord(value) && isId(value.Id) && hasText(value.Title);
}

function parseSnapshot(value: unknown): MetroSnapshot {
  if (!isRecord(value) || value.schemaVersion !== 1 || !hasText(value.fetchedAt)
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|\+00:00)$/.test(value.fetchedAt)
    || !Number.isFinite(Date.parse(value.fetchedAt)) || !Array.isArray(value.lines) || !value.lines.length || !value.lines.every(isLine)
    || !Array.isArray(value.groups) || !value.groups.length || !value.groups.every(isGroup)
    || !Array.isArray(value.stations) || !value.stations.length || !value.stations.every(isStation)
    || !Array.isArray(value.announcements) || !value.announcements.every(isAnnouncement)) {
    throw new Error('Metro İstanbul CMS paketi geçersiz.');
  }

  const lines = new Map(value.lines.map(line => [line.Id, line]));
  if (lines.size !== value.lines.length || new Set(value.lines.map(line => line.Name)).size !== value.lines.length
    || new Set(value.groups.map(group => group.Group)).size !== value.groups.length) {
    throw new Error('Metro İstanbul CMS paketinde yinelenen hat veya grup var.');
  }

  const grouped = new Set<number>();
  for (const group of value.groups) {
    for (const [rawId, code] of Object.entries(group.Lines)) {
      const lineId = Number(rawId);
      if (String(lineId) !== rawId || lines.get(lineId)?.Name !== code || grouped.has(lineId)) {
        throw new Error('Metro İstanbul CMS hat grubu eşleşmiyor.');
      }
      grouped.add(lineId);
    }
  }
  const stations = new Map<number, Set<number>>();
  for (const station of value.stations) {
    const stationIds = stations.get(station.LineId) ?? new Set<number>();
    if (!lines.has(station.LineId) || stationIds.has(station.Id)) {
      throw new Error('Metro İstanbul CMS istasyonu eşleşmiyor veya yineleniyor.');
    }
    stationIds.add(station.Id);
    stations.set(station.LineId, stationIds);
  }
  if (value.lines.some(line => line.IsActive && (!grouped.has(line.Id) || !stations.has(line.Id)))) {
    throw new Error('Metro İstanbul CMS paketinde aktif hat bilgisi eksik.');
  }
  return { fetchedAt: value.fetchedAt, lines: value.lines, groups: value.groups, stations: value.stations, announcements: value.announcements };
}

export async function readMetroSnapshot(baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<MetroSnapshot> {
  const base = new URL(`${baseUrl.replace(/\/+$/, '')}/`);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('Metro İstanbul CMS paketi HTTPS adresi gerektirir.');
  }
  const errors = [];
  for (const file of ['current.json', 'previous.json']) {
    try {
      const response = await fetchImpl(new URL(file, base), { signal: AbortSignal.timeout(4_000) });
      if (!response.ok) throw new Error(`Metro İstanbul CMS ${file} HTTP ${response.status}`);
      return parseSnapshot(await response.json());
    } catch (error) {
      errors.push(error);
    }
  }
  throw new AggregateError(errors, 'Doğrulanmış Metro İstanbul CMS paketi bulunamadı.');
}
