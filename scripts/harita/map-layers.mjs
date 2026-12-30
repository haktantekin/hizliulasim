import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { treePage, tileCount } from '../../src/app/harita/ortakoy/tree-grid.ts';
import { inView } from '../../src/lib/workplaces.ts';

export const guideLabel = (title) =>
  title
    .replace(/\s+(?:nasıl gidilir|yol tarifi)\b.*$/iu, '')
    .replace(/[’'][yn]?[ae]$/iu, '')
    .trim();
export const identity = (name) =>
  guideLabel(name)
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\balisveris\s*(?:ve\s*yasam\s*)?merkezi\b/gu, 'avm')
    .replace(/[^a-z0-9]/g, '');
const tepe = '/ulasim-rehberi/avmler/tepe-nautilus-avm';
export function matchGuide(g, rows) {
  const key = identity(g.name);
  if (!key || !g.href.startsWith('/ulasim-rehberi/')) return;
  const valid = rows.filter(([a, b, k, n]) => {
    if (identity(n) !== key) return false;
    if (g.href.includes('/avmler/') && k !== 'mall') return false;
    // Known displaced guide coordinate. Only anchor this exact, named venue.
    if (
      g.href === tepe &&
      k === 'mall' &&
      key === 'tepenautilusavm' &&
      Math.abs(a - 2903150) < 50 &&
      Math.abs(b - 4099962) < 50
    )
      return true;
    return Math.hypot((a / 1e5 - g.longitude) * 83800, (b / 1e5 - g.latitude) * 111100) <= 300;
  });
  return valid.length === 1 ? valid[0] : undefined;
}

export function buildMapLayers(pages, folder, regions) {
  const source = (name) => JSON.parse(readFileSync(join(folder, name + '.json'), 'utf8'));
  const out = {},
    names = new Map(),
    counts = {};
  const place = (row) => {
    const x = row[0] / 1e5,
      y = row[1] / 1e5;
    const key = treePage(
      Math.floor((x / 360 + 0.5) * tileCount),
      Math.floor(((1 - Math.asinh(Math.tan((y * Math.PI) / 180)) / Math.PI) / 2) * tileCount),
    );
    (out[key] ??= []).push(row);
    counts[row[2]] = (counts[row[2]] || 0) + 1;
  };
  const eligible = (x, y) =>
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    regions.some(({ bounds: [w, s, e, n], rings }) => {
      if (x < w || x > e || y < s || y > n) return false;
      let hit = false;
      for (const ring of rings)
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [a, b] = ring[i],
            [c, d] = ring[j];
          if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
        }
      return hit;
    });
  const add = (x, y, k, n, meta) => {
    if (!n || !eligible(x, y)) return;
    const r = [Math.round(x * 1e5), Math.round(y * 1e5), k, n];
    if (meta) r.push(meta);
    place(r);
  };
  const include = (row) => {
    place(row);
    if (row[2] === 'bus_stop') return;
    const id = identity(row[3]);
    if (!names.has(id)) names.set(id, []);
    names.get(id).push(row);
  };
  for (const row of Object.values(pages).flat()) {
    if (['guide', 'library', 'cafe'].includes(row[2])) continue;
    include(row);
  }
  const groups = new Map();
  for (const g of source('guides').points) {
    if (!g.href.startsWith('/ulasim-rehberi/') || !eligible(g.longitude, g.latitude)) continue;
    const key = identity(g.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(g);
  }
  let matched = 0;
  for (const [key, list] of groups) {
    for (const g of list) {
      const row = list.length === 1 && matchGuide(g, names.get(key) ?? []);
      if (row) {
        row[4] = g.href;
        matched++;
      } else add(g.longitude, g.latitude, 'guide', guideLabel(g.name), g.href);
    }
  }
  for (const k of ['toilets', 'parking', 'restaurants'])
    for (const p of source(k).points) add(p.longitude, p.latitude, k, p.name);
  for (const p of source('clinics').centers)
    if (p.province === 'İstanbul') add(p.longitude, p.latitude, 'clinics', p.name);
  for (const [, y, x, province, , brand, title] of source('fuel').stations)
    if (province === 'İstanbul') add(x, y, 'fuel', title || brand || 'Akaryakıt istasyonu');
  for (const k of ['atms', 'wifi', 'library', 'taxi', 'cargo', 'market', 'bread']) {
    const input = JSON.parse(gunzipSync(readFileSync('src/data/' + k + '.json.gz')));
    for (const [, y, x, province, , provider, , , title] of input[k])
      if (province === 'İstanbul') add(x, y, k, k === 'atms' ? provider + ' ATM' : title || provider);
  }
  for (const p of source('venues').items) {
    const work = inView(p, 'work');
    if (p.kind !== 'cafe' && !work) continue;
    const flags =
      (work ? 'w' : '') +
      (p.wifi === 'yes' ? 'i' : '') +
      (p.power === 'yes' ? 'p' : '') +
      (p.laptop === 'yes' ? 'l' : '');
    add(p.longitude, p.latitude, p.kind === 'cafe' ? 'cafes' : 'work', p.name, flags);
  }
  console.log('Matched guides', matched, JSON.stringify(counts));
  return out;
}
