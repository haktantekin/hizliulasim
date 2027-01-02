import { createHash } from 'node:crypto';
import { districtSamples, reviewWalks, maxSourceAge } from '../../src/lib/transit/mobility-reviews.ts';
import { bounds, inside } from './walk-evidence.mjs';

import { cityExtract, feed } from './walk-city.mjs';

// Quality checks only. These windows do not bound the routing graph.
export const zones = districtSamples.map(([district]) => {
  const boxes = reviewWalks.filter(([name]) => name === district).map(bounds);
  return boxes[0].map((_, i) => (i < 2 ? Math.min : Math.max)(...boxes.map(box => box[i])));
});

// Full 39-window OSM snapshot. Key by name so sorting cannot shift a district's minimum.
export const baseline = {
  Adalar: 298, Arnavutköy: 1627, Ataşehir: 2343, Avcılar: 1946, Bağcılar: 2279,
  Bahçelievler: 2092, Bakırköy: 1529, Başakşehir: 2194, Bayrampaşa: 2871, Beşiktaş: 1906,
  Beykoz: 908, Beylikdüzü: 2302, Beyoğlu: 3357, Büyükçekmece: 749, Çatalca: 655,
  Çekmeköy: 1378, Esenler: 2578, Esenyurt: 2036, Eyüpsultan: 2592, Fatih: 3356,
  Gaziosmanpaşa: 2732, Güngören: 2441, Kadıköy: 2725, Kağıthane: 2889, Kartal: 1457,
  Küçükçekmece: 1339, Maltepe: 2013, Pendik: 1954, Sancaktepe: 1519, Sarıyer: 657,
  Silivri: 1503, Sultanbeyli: 1647, Sultangazi: 2007, Şile: 564, Şişli: 3257,
  Tuzla: 1304, Ümraniye: 1977, Üsküdar: 1332, Zeytinburnu: 2092,
};
const root = 'https://data.ibb.gov.tr/dataset/';
export const sources = {
  gates: root + 'd6027190-9ee8-41d3-bd80-8a7ea3e85dc0/resource/787f2bde-c506-4b79-8e50-5b1ab2efe1ea/download/gecitler_veri_seti.geojson',
  streets: root + 'abaf2b08-5176-4217-af0c-81923b86f937/resource/19a399e4-8d96-4b23-8a32-db202cbcd3d1/download/yayalastirma_verisi.geojson',
  osm: feed,
};

export async function download(fetcher = fetch) {
  async function json(key) {
    const response = await fetcher(sources[key], {
      signal: AbortSignal.timeout(30000),
      headers: { 'User-Agent': 'HizliUlasim/1.0 (local pedestrian audit; https://hizliulasim.com/iletisim)',
        Accept: 'application/json, application/geo+json' },
    });
    if (!response.ok) throw Error(key + ' HTTP ' + response.status);
    return response.json();
  }
  // Finish the municipal reads before mutating the PBF so a failed fetch
  // cannot release the refresh lock with a replication job still running.
  const [gates, streets] = await Promise.all([json('gates'), json('streets')]);
  return { gates, streets, ...await cityExtract(fetcher) };
}

export function validateCity(gates, streets) {
  const point = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
    p[0] > 27 && p[0] < 31 && p[1] > 40 && p[1] < 42;
  const line = ps => Array.isArray(ps) && ps.length >= 2 && ps.every(point);
  function road({ geometry: g }) {
    return g?.type === 'LineString' ? line(g.coordinates) :
      g?.type === 'MultiLineString' && g.coordinates.length > 0 && g.coordinates.every(line);
  }
  if (gates?.type !== 'FeatureCollection' || gates.features.length < 1400 ||
      !gates.features.every(f => f.geometry?.type === 'Point' && point(f.geometry.coordinates) &&
        typeof f.properties?.GATE_NAME === 'string')) throw Error('Eksik İBB geçit verisi');
  if (streets?.type !== 'FeatureCollection' || streets.features.length < 1900 || !streets.features.every(road))
    throw Error('Eksik İBB yayalaştırma verisi');
}

export function checkOsm(osm, now, previousDate, city = false) {
  const stamp = Date.parse(osm?.osm3s?.timestamp_osm_base);
  if (!Number.isFinite(stamp) || stamp < Date.parse(previousDate) || stamp > now || now - stamp >= maxSourceAge ||
      osm.remark || !Array.isArray(osm.elements)) throw Error('Eski veya eksik OSM yanıtı');
  const nodes = new Map(), ways = new Map();
  for (const el of osm.elements) {
    const { id, type, lat, lon } = el;
    if (!Number.isSafeInteger(id)) throw Error('OSM kimliği eksik');
    if (type === 'node' && Number.isFinite(lat) && Number.isFinite(lon) && !nodes.has(id)) nodes.set(id, el);
    else if (type === 'way' && el.tags && el.nodes?.length > 1 && !ways.has(id)) ways.set(id, el);
    else throw Error('Bozuk veya yinelenen OSM kaydı');
  }
  if (city && (nodes.size < 1000000 || ways.size < 220000)) throw Error('Eksik İstanbul yol ağı');
  for (const w of ways.values()) if (w.nodes.some(id => !(city && id === null) && !nodes.has(id)))
    throw Error('Eksik OSM düğümü');
  const coverage = zones.map(zone => {
    let count = 0;
    for (const w of ways.values()) if (w.tags.highway && w.nodes.some(id => {
      const p = nodes.get(id);
      return p && inside(zone, p.lat, p.lon);
    })) count++;
    return count;
  });
  for (const [i, [district]] of districtSamples.entries()) {
    if (!(coverage[i] >= baseline[district] * .8)) throw Error(district + ' OSM kapsamı eksik');
  }
  return { nodes, ways, coverage };
}

export function checksum(data) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export function fingerprints({ gates, streets, osm, obstacles, crossings }) {
  // Ignore result order.
  const sorted = rows => checksum(rows.map(row => JSON.stringify(row)).sort());
  // Stream the large extract into the digest instead of holding its JSON twice.
  const hash = createHash('sha256');
  for (const element of [...osm.elements].sort((a, b) => a.type === b.type ? a.id - b.id : a.type < b.type ? -1 : 1))
    hash.update(JSON.stringify(element)).update('\n');
  if (obstacles) hash.update(JSON.stringify(obstacles)).update(JSON.stringify(crossings));
  return { gates: sorted(gates.features), streets: sorted(streets.features), osm: hash.digest('hex') };
}
