import type { MetroStation } from '../../types/metro.ts';
import { parseSavedTransitStop, type SavedTransitStop } from './saved-transit.ts';

// The shared account and device stores preserve IDs. IETT codes stay bus-only.
export function metroCode(id: string) {
  return /^metro:(M\d+[A-Z]*):[1-9]\d*$/u.exec(id)?.[1];
}

export function toFavoriteMetroStation(station: MetroStation): SavedTransitStop | null {
  const code = station.LineName?.trim().toUpperCase();
  const id = `metro:${code}:${station.Id}`;
  if (station.IsActive === false || !metroCode(id) || !Number.isSafeInteger(station.Id)) return null;
  return parseSavedTransitStop({
    id,
    name: station.Description?.trim() || station.Name,
    latitude: Number(String(station.DetailInfo?.Latitude).replace(',', '.')),
    longitude: Number(String(station.DetailInfo?.Longitude).replace(',', '.')),
  });
}

export function stopCaption(stop: SavedTransitStop) {
  const code = metroCode(stop.id);
  return code ? code + ' Metro' : stop.stopCode ? 'Durak ' + stop.stopCode : undefined;
}

export function stopLabel(stop: SavedTransitStop) {
  const code = metroCode(stop.id);
  return code ? code + ' · ' + stop.name : stop.stopCode ? stop.name + ' (' + stop.stopCode + ')' : stop.name;
}

function normalize(value: string) {
  return value.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').trim();
}

export function searchMetroStations(stations: MetroStation[], term: string) {
  const query = normalize(term);
  if (!query) return [];
  const words = query.split(/\s+/u);
  const matches = new Map<string, SavedTransitStop>();
  for (const station of stations) {
    const stop = toFavoriteMetroStation(station);
    if (!stop) continue;
    const name = normalize(stop.name);
    const code = normalize(metroCode(stop.id)!);
    if (words.every(word => /^m\d/u.test(word)
      ? code === word || code.replace(/[a-z]+$/u, '') === word
      : name.includes(word))) {
      matches.set(stop.id, stop);
    }
  }
  return [...matches.values()].sort((a, b) =>
    Number(normalize(b.name) === query) - Number(normalize(a.name) === query));
}
