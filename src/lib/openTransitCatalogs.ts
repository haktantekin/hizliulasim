import type izmir from '../data/izmir-rail.json';
import type ferries from '../data/istanbul-ferries.json';

export type IzmirCatalog = typeof izmir;
export type FerryCatalog = typeof ferries;
type Stamp = { checked: string };

function verify(condition: unknown): asserts condition {
  if (!condition) throw Error('Açık ulaşım kataloğu geçersiz.');
}

function envelope<T>(raw: unknown, city: string): T & Stamp {
  const data = raw as T & Stamp & { city: string; schema: number; date: string };
  verify(data?.city === city && data.schema === 1 && /^\d{4}-\d{2}-\d{2}$/.test(data.date));
  const time = Date.parse(data.checked);
  verify(Number.isFinite(time) && time <= Date.now() + 60_000);
  return data;
}

function text(value: string) {
  return typeof value === 'string' && value.trim().length > 0;
}

function identifiers(ids: number[], minimum: number) {
  verify(ids.length >= minimum && new Set(ids).size === ids.length && ids.every(i => Number.isSafeInteger(i) && i > 0));
}

function frequencies(rows: IzmirCatalog['service']) {
  verify(Array.isArray(rows) && rows.every(row =>
    [1, 2, 3].includes(row.TarifeId) && Number.isFinite(row.Aralik) && row.Aralik > 0 &&
    [row.BaslangicSaati, row.BitisSaati].every(t => /^[0-2]\d:[0-5]\d:[0-5]\d$/.test(t))));
}

export function readIzmirCatalog(raw: unknown) {
  const data = envelope<IzmirCatalog>(raw, 'izmir');
  identifiers(data.izban.map(s => s.IstasyonId), 41);
  identifiers(data.metro.map(s => s.IstasyonId), 24);
  identifiers(data.piers.map(s => s.IskeleId), 11);
  verify(data.izban.every(s => text(s.IstasyonAdi)));
  verify(data.trams.length >= 8 && data.service.length >= 3);
  frequencies(data.service);
  for (const tram of data.trams) {
    verify(text(tram.label));
    identifiers(tram.stops.map(s => s.IstasyonId), 2);
    frequencies(tram.service);
  }
  const stops = [...data.metro, ...data.piers, ...data.trams.flatMap(s => s.stops)];
  verify(stops.every(s => text(s.Adi) && Number.isFinite(s.Enlem) && Number.isFinite(s.Boylam)));
  for (const s of [...data.izban, ...stops]) {
    verify(+s.Enlem > 37 && +s.Enlem < 40 && +s.Boylam > 25 && +s.Boylam < 29);
  }
  return data;
}

function inMarmara(lng: number, lat: number) {
  return Number.isFinite(lng) && Number.isFinite(lat) && lng > 27 && lng < 31 && lat > 40 && lat < 42;
}

export function readFerryCatalog(raw: unknown) {
  const data = envelope<FerryCatalog>(raw, 'istanbul');
  verify(data.lines.length >= 67 && new Set(data.lines.map(l => l.name)).size >= 43);
  verify(new Set(data.piers.map(p => p.name)).size >= 98);
  verify(data.lines.every(l => text(l.name) && text(l.route) && text(l.operator) &&
    Array.isArray(l.path) && l.path.length > 1 && l.path.every(([lng, lat]) => inMarmara(lng, lat))));
  verify(data.piers.every(p => text(p.name) && inMarmara(p.lng, p.lat)));
  data.lines.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  data.piers.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  return data;
}
