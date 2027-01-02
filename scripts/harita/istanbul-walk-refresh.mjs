// A separate worker publishes private snapshots. Never write to public/.
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { retireCity } from './walk-city.mjs';
import { compileStreets } from './istanbul-pedestrian.mjs';
import { compileAccess } from './istanbul-walk-access.mjs';
import { evidenceFilter, municipalEvidence } from './walk-evidence.mjs';
import { checkOsm, checksum, download, fingerprints, sources, validateCity } from './walk-sources.mjs';
import { localTerrain } from '../../src/lib/transit/mobility-source.ts';
import { mobilityArea, mobilityLevels, walkLevel } from '../../src/lib/transit/mobility.ts';
import { graphDigest, graphName, reviewedNetwork, packReviewedGraph, openReviewedGraph } from '../../src/lib/transit/reviewed-network.ts';
import { activeReview as reviewFile, onWalkServer } from '../../src/lib/transit/walk-storage.ts';
import { districtSamples, originalSeven, reviewCount, reviewResult, reviewWalks, reviewProfiles, reviewVersion, reviewedPath, freshReview,
  reviewInterval, hour } from '../../src/lib/transit/mobility-reviews.ts';

function obstacles(osm, { nodes, ways }) {
  const elements = [], kerbs = new Set(), crossings = [];
  const obstacle = t => t && (t.highway === 'steps' || t.kerb || t['kerb:height'] || t.barrier === 'kerb');
  for (const p of nodes.values()) if (obstacle(p.tags)) {
    elements.push(p);
    kerbs.add(p.id);
  }
  for (const w of ways.values()) {
    const crossing = w.tags.highway && w.nodes.some(id => kerbs.has(id));
    if (!crossing && !obstacle(w.tags)) continue;
    const item = { ...w, geometry: w.nodes.map(id => nodes.get(id)) };
    if (crossing) crossings.push(item);
    if (obstacle(w.tags)) elements.push(item);
  }
  const { osm3s } = osm;
  const access = compileAccess({ osm3s, elements }, { osm3s, elements: crossings });
  for (const kind of ['steps', 'kerb']) if (!access.features.some(f => f.kind === kind))
    throw Error('Eksik engel verisi: ' + kind);
  return access;
}

export function evaluateWalks(osm, access, ibb, sample, walks = reviewWalks) {
  const graph = compileStreets(osm, access, sample, evidenceFilter(ibb, osm), true);
  return probes(reviewedNetwork(graph, access, sample), walks);
}

function probes(paths, walks) {
  return walks.flatMap(([district, origin, destination]) => reviewProfiles.map(profile => {
    const base = { district, origin, destination, profile };
    const [verified] = paths(origin, destination, profile, true);
    if (verified) return { ...base, state: 'verified', path: verified };
    // The ordinary graph may allow a residential road with no sidewalk data.
    // It is only allowed to supply a turn-free preview in this review.
    const [preview] = paths(origin, destination, profile, true, true);
    if (preview && (preview.mobility.sidewalkGaps?.length || preview.mobility.steepMeters > 0) && !preview.mobility.turns.length)
      return { ...base, state: 'preview', path: preview };
    return { ...base, state: 'no_route' };
  }));
}

async function assess(data, previous, now, force, folder) {
  const { gates, streets, osm } = data;
  validateCity(gates, streets);
  const city = data.sequence !== undefined;
  const network = checkOsm(osm, now, previous?.version === reviewVersion ? previous.osmDate : undefined, city);
  const hashes = fingerprints(data);
  const changed = Object.keys(hashes).filter(key => hashes[key] !== previous?.hashes?.[key]);
  const common = { version: reviewVersion, checked: now, osmDate: osm.osm3s.timestamp_osm_base,
    sources, hashes, changed, sequence: data.sequence, coverage: network.coverage };
  if (!force && !changed.length && previous.version === reviewVersion && previous.results &&
      checksum(previous.results) === previous.resultsHash) {
    const renewed = { ...previous, ...common };
    if (complete(renewed, now) && previous.osmDate === common.osmDate && previous.graphHash) {
      const bytes = await readFile(join(folder, graphName(previous.graphHash))).catch(() => null);
      if (bytes && graphDigest(bytes) === previous.graphHash) return renewed;
    }
  }
  const ibb = municipalEvidence([mobilityArea], gates, streets);
  const access = city ? compileAccess(data.obstacles, data.crossings) : obstacles(osm, network);
  if (city && (access.features.length < 3000 || !['steps', 'kerb'].every(k => access.features.some(f => f.kind === k))))
    throw Error('Eksik İstanbul engel verisi');
  const sample = localTerrain(104);
  const graph = compileStreets(osm, access, sample, evidenceFilter(ibb, osm), true);
  const results = probes(reviewedNetwork(graph, access, sample), reviewWalks);
  const bytes = packReviewedGraph(graph, access);
  const graphHash = graphDigest(bytes);
  const report = { ...common, evaluated: now, graphHash, results, resultsHash: checksum(results),
    counts: { gates: gates.features.length, streets: streets.features.length,
      osmWays: network.ways.size, osmNodes: network.nodes.size, barriers: access.features.length,
      localVehicleGates: ibb.vehicles.length, localPedestrianLines: ibb.streets } };
  if (!complete(report, now)) throw Error('Güzergâh sonuçları eksik veya tutarsız');
  // Publish the immutable graph before switching current.json to its digest.
  const file = join(folder, graphName(graphHash));
  const tmp = file + '.' + process.pid + '.tmp';
  await writeFile(tmp, bytes);
  await rename(tmp, file);
  return report;
}

function complete(report, now) {
  return reviewWalks.every(walk => reviewProfiles.every(profile =>
    reviewedPath(report, walk, profile, now) !== undefined));
}

function summary(report) {
  const date = time => new Date(time).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
  const lines = ['# İstanbul yaya bağlantıları', '', 'Yerel veri kontrolü · ' + date(report.checked) + ' (İstanbul)', ''];
  if (report.failed) {
    lines.push('Kaynak kontrolü tamamlanamadı. Otomatik yönlendirme kapalı. Bir saat sonra tekrar denenecek.');
  } else {
    const label = ({ state, path }) => {
      if (state === 'verified') return mobilityLevels.verified + ' · ' + (path.mobility.endsBeforeGate
        ? 'Bariyer önüne kadar yönlendirme · ' : 'Navigasyon açık · ') + path.meters + ' m';
      if (state === 'preview') {
        const gap = path.mobility.sidewalkGaps?.reduce((sum, item) => sum + item.meters, 0) ?? 0;
        const steep = path.mobility.steepMeters;
        return mobilityLevels[walkLevel(path.mobility)] + (steep ? ' · ' + steep + ' m dik eğim' : '')
          + (gap ? ' · ' + gap + ' m belirsiz' : '');
      }
      return state === 'no_route' ? 'Bağlantı bulunamadı' : 'Bağlantı doğrulanamadı';
    };
    lines.push('Son rota hesabı ' + date(report.evaluated) + ' · OSM veri zamanı ' + date(report.osmDate));
    const verified = report.results.filter(r => r.state === 'verified').length;
    lines.push('', 'İstanbul genelinde her istek kendi yaya güzergâhına göre değerlendirilir. Aşağıdaki örnekler otomatik test içindir.');
    lines.push('', report.results.length + ' kontrolün ' + verified + ' tanesinde navigasyon açık.');
    for (const [title, walks] of [['İlçe örnekleri', districtSamples], ['Önceki yedi hedef', originalSeven]]) {
      lines.push('', '## ' + title, '', '| İlçe | Hedef koordinatı | Tekerlekli sandalye | Bebek arabası |',
        '|---|---|---|---|');
      for (const walk of walks) {
        const cells = reviewProfiles.map(p => label(reviewResult(report, walk, p)));
        lines.push('| ' + [walk[0], walk[2].join(', '), ...cells].join(' | ') + ' |');
      }
    }
    lines.push('', 'Belirsiz mesafe, kaldırım bağlantısı doğrulanamayan bölümlerin toplamıdır. ' +
      'Bu değerlendirme harita verilerine dayanır. Sahada geçiş garantisi vermez.');
  }
  lines.push('', 'Yerel geliştirme sunucusu açıkken kontroller otomatik çalışır. Sonraki kontrol en erken ' +
    date(report.checked + (report.failed ? hour : reviewInterval)) + '.',
    '', '[İBB geçitler](' + sources.gates + ') · [İBB yayalaştırma](' + sources.streets +
    ') · [© OpenStreetMap katkıcıları](https://www.openstreetmap.org/copyright)', '');
  return lines.join('\n');
}

async function publish(file, report) {
  const temp = file + '.' + process.pid + '.tmp';
  await writeFile(temp, JSON.stringify(report) + '\n');
  await rename(temp, file);
  await writeFile(join(dirname(file), 'durum.md'), summary(report));
}

// Shared by manual runs and the dev server. No partial update is ever visible.
export async function refresh({ file = reviewFile, fetchSources = download, now = Date.now(),
  ifDue = false, force = false, recheck = false } = {}) {
  const lock = file + '.lock';
  await mkdir(dirname(file), { recursive: true });
  try {
    await writeFile(lock, '', { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const last = await stat(lock).catch(() => null);
    if (!last || now - last.mtimeMs < 15 * 60000) return;
    await unlink(lock);
    return refresh({ file, fetchSources, now, ifDue, force, recheck });
  }
  try {
    const previous = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
    // Compare routing changes on identical inputs without renewing source freshness.
    if (recheck) {
      if (!previous || previous.failed || !freshReview(previous, now)) throw Error('Güncel yaya verisi bulunamadı');
      const bytes = await readFile(join(dirname(file), graphName(previous.graphHash)));
      if (graphDigest(bytes) !== previous.graphHash) throw Error('Yaya ağı doğrulanamadı');
      const results = probes(openReviewedGraph(bytes, previous.osmDate, localTerrain(104)), reviewWalks);
      const report = { ...previous, evaluated: now, results, resultsHash: checksum(results) };
      if (!complete(report, now)) throw Error('Güzergâh sonuçları eksik veya tutarsız');
      await publish(file, report);
      return report;
    }
    const elapsed = now - previous?.checked;
    if (ifDue && elapsed >= 0 && previous.version === reviewVersion &&
        elapsed < (previous.failed ? hour : reviewInterval)) return;
    try {
      const report = await assess(await fetchSources(), previous, now, force, dirname(file));
      await publish(file, report);
      if (previous?.graphHash && previous.graphHash !== report.graphHash && /^[a-f0-9]{64}$/.test(previous.graphHash))
        await unlink(join(dirname(file), graphName(previous.graphHash))).catch(() => {});
      if (file === reviewFile && previous?.sequence < report.sequence) await retireCity(previous.sequence);
      return report;
    } catch (error) {
      // Do not renew a positive decision on a failed or truncated fetch.
      await publish(file, { version: reviewVersion, checked: now, osmDate: previous?.version === reviewVersion ? previous.osmDate : undefined,
        failed: true, results: [], message: error.message });
      throw error;
    }
  } finally {
    await unlink(lock);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.NODE_ENV === 'production' && !onWalkServer) throw Error('Yaya verisi için kalıcı klasör gerekiyor');
  const recheck = process.argv.includes('--recheck');
  const report = await refresh({ ifDue: process.argv.includes('--if-due'), force: process.argv.includes('--force'), recheck });
  if (report) {
    console.log(recheck || report.evaluated === report.checked ? reviewCount + ' kontrol tamamlandı' : 'Veri aynı, son kararlar korundu',
      report.osmDate, report.changed, report.counts);
    console.table(report.results.map(({ district, destination, profile, state, path }) => ({
      district, destination: destination.join(','), profile, state, meters: path?.meters,
      gapMeters: path?.mobility.sidewalkGaps?.reduce((sum, gap) => sum + gap.meters, 0),
      turns: path?.mobility.turns.length,
    })));
  }
}
