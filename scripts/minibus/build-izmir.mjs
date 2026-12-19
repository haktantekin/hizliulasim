// node --experimental-strip-types scripts/minibus/build-izmir.mjs [hatlar.json ucretler-directory]
// The optional local files are the original municipal responses, one <hatKodu>.json per fare table.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { slugify } from '../../src/lib/slugify.ts';

const endpoint = 'https://minibusguzergahlari.izmir.bel.tr/api/minibus/';
const [lineFile, fareDirectory] = process.argv.slice(2);
if (Boolean(lineFile) !== Boolean(fareDirectory)) throw Error('İki kaynak yolu da gerekli.');

async function getArray(path, localPath) {
  let rows;
  if (localPath) {
    rows = JSON.parse(await readFile(localPath, 'utf8'));
  } else {
    await wait(350);
    const response = await fetch(endpoint + path, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error(path + ' HTTP ' + response.status);
    rows = await response.json();
  }
  if (!Array.isArray(rows)) throw Error('Geçersiz veri ' + path);
  return rows;
}

const clean = text => (text || '').replace(/&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/[\t ]+/g, ' ').replace(/\r/g, '').trim();
const byCode = new Map();
for (const row of await getArray('hatlar', lineFile)) {
  const code = clean(row.hatKodu);
  if (!/^[A-ZÇĞİÖŞÜ0-9]+$/i.test(code) || !row.hatAdi?.trim() || !Array.isArray(row.guzergahlar)) {
    throw Error('Geçersiz hat ' + code);
  }
  if (!byCode.has(code)) byCode.set(code, []);
  byCode.get(code).push(row);
}
if (!byCode.size) throw Error('Boş hat listesi');

function routeLabel(value) {
  // Many returns are coded GİDİŞ in "yon". Only use the label carried by the named variant.
  const title = clean(value).replace(/^M\d+\s*:\s*/i, '').replace(/HisarDönüşr$/, 'Hisar Dönüş')
    .replace(/armağanlargidiş$/, 'armağanlar gidiş');
  const match = title.match(/\s*\(?(g[iİıI]d[iİıI][şs]|d[öo]n[üu][şs]|r[iİıI]ng)\)?\s*$/iu);
  if (!match) {
    const middle = title.match(/\s(gidiş|dönüş) (?=\()/iu);
    return middle
      ? { title: title.replace(middle[0], ' '), direction: slugify(middle[1]) === 'donus' ? 'Dönüş' : 'Gidiş' }
      : { title, direction: '' };
  }
  const direction = { gidis: 'Gidiş', donus: 'Dönüş', ring: 'Ring' }[slugify(match[1])];
  return { title: title.slice(0, match.index).trim() || title, direction };
}

function detailsFor(rows) {
  // Prefer the named districts over the older Merkez duplicates with missing descriptions.
  const sorted = [...rows].sort((a, b) => b.guzergahlar.length - a.guzergahlar.length
    || Number(a.ilce === 'Merkez') - Number(b.ilce === 'Merkez'));
  const shapes = [];
  const routes = [];
  for (const variant of sorted[0].guzergahlar) {
    const coords = JSON.parse(variant.koordinatJson);
    if (!Array.isArray(coords) || coords.length < 2 || !coords.every(([lat, lng]) =>
      Number.isFinite(lat) && Number.isFinite(lng) && lat > 37 && lat < 40 && lng > 25 && lng < 29.5)) {
      throw Error('Geçersiz güzergâh ' + variant.guzergahAdi);
    }
    const shape = JSON.stringify(coords);
    if (!shapes.includes(shape)) shapes.push(shape);
    const entry = {
      ...routeLabel(variant.guzergahAdi),
      shape: shapes.indexOf(shape),
      // The portal includes a few unresolved notes marked with question marks.
      description: clean(variant.aciklama).includes('??') ? '' : clean(variant.aciklama),
    };
    if (!entry.title) throw Error('Eksik güzergâh adı');
    if (!routes.some(r => r.title === entry.title && r.direction === entry.direction
      && r.shape === entry.shape && r.description === entry.description)) routes.push(entry);
  }
  // Start with the branch whose name matches the line and prefer its outbound direction.
  const compact = text => slugify(text).replaceAll('-', '');
  const primary = compact(rows[0].hatAdi);
  routes.sort((a, b) => Number(compact(b.title) === primary) - Number(compact(a.title) === primary)
    || Number(a.direction === 'Dönüş') - Number(b.direction === 'Dönüş'));
  return { routes, shapes };
}

const lines = [];
const details = {};
for (const [code, rows] of byCode) {
  const districts = [...new Set(rows.map(row => clean(row.ilce)).filter(name => name && name !== 'Merkez'))]
    .sort((a, b) => a.localeCompare(b, 'tr'));
  const name = clean(rows[0].hatAdi);
  const slug = slugify(code + '-' + name.replace(/[–—/]/g, '-'));
  if (!districts.length || lines.some(line => line.slug === slug)
    || rows.some(row => clean(row.hatAdi) !== name)) throw Error('Hat eşleştirmesini kontrol edin ' + code);
  const prices = await getArray('ucretler/' + encodeURIComponent(code),
    fareDirectory && join(fareDirectory, code + '.json'));
  const fares = [];
  for (const item of prices) {
    const label = clean(item.aciklama);
    const amount = item.ucret;
    if (!label || !Number.isFinite(amount) || amount <= 0) throw Error('Geçersiz tarife ' + code);
    if (!fares.some(f => f.label === label && f.amount === amount)) fares.push({ label, amount });
  }
  const { routes, shapes } = detailsFor(rows);
  lines.push({ code, name, slug, districts });
  details[code] = { routes, shapes, fares };
}
lines.sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true }));
const catalog = { source: endpoint + 'hatlar', generatedAt: new Date().toISOString(), lines };
const save = (name, data) => writeFile(new URL('../../src/data/' + name + '.snapshot.json', import.meta.url),
  JSON.stringify(data, null, 2) + '\n');
await save('izmir-minibus', catalog);
await save('izmir-minibus-details', details);
console.log('Hat', lines.length, 'güzergâh', Object.values(details).flatMap(d => d.routes).length,
  'tarifeli hat', Object.values(details).filter(d => d.fares.length).length);
