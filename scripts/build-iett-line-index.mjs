// Refresh after publishing a new İETT package, outside the web request and Next build.
// node --env-file=.env.local --experimental-strip-types scripts/build-iett-line-index.mjs
import { writeFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { loadActiveIettStaticPackage, readIettLineFromPackage } from '../src/lib/iett-static/source.ts';
import { istanbulLineSlug } from '../src/lib/busDirectory.ts';
import { iettHospitalVariantParentCode } from '../src/lib/iett-route-variant-codes.ts';
import { repairTurkishMojibake } from '../src/lib/textEncoding.ts';

const source = await loadActiveIettStaticPackage();
if (source.usedFallback) throw Error('Refusing to replace the index with a fallback package.');
const codes = Object.keys(source.manifest.indexes.lines).sort();
const index = new Map();
const stops = new Set(source.directory.stops.map(stop => stop.SDPICARETNO));
const text = value => repairTurkishMojibake(value ?? '').trim().toLocaleUpperCase('tr-TR');

async function read(code) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await readIettLineFromPackage(source, code);
    } catch (error) {
      if (attempt >= 2 || error.code !== 'READ_FAILED') throw error;
      await pause(1000 * 2 ** attempt);
    }
  }
}

// Each entry describes the public ordered stop list, never a promise about
// individual departures. 19V variants are handled from their own directed data.
let cursor = 0;
async function collect() {
  while (cursor < codes.length) {
    const code = codes[cursor++];
    if (!istanbulLineSlug(code) || code === iettHospitalVariantParentCode) continue;
    const line = await read(code);
    if (!line) throw Error('Missing line ' + code);
    const rows = [];
    for (const direction of ['D', 'G']) {
      const ordered = line.stops.filter(s => s.YON === direction).sort((a, b) => a.SIRANO - b.SIRANO);
      const terminal = text(ordered.at(-1)?.DURAKADI);
      if (!terminal || ordered.length < 2 || ordered.some((s, i) =>
        s.SIRANO !== i + 1 || s.HATKODU !== code || text(s.YON_ADI) !== terminal || !stops.has(s.DURAKKODU))) continue;
      const matches = line.schedules.filter(s => s.SHATKODU === code && s.SYON === direction && text(s.GUZERGAH_ISARETI) === terminal);
      if (!matches.length) continue;
      rows.push({ code, direction, terminal, stops: ordered.map(s => s.DURAKKODU).join(' ') });
    }
    if (rows.length) index.set(code, rows);
    if (cursor % 100 === 0) console.log(cursor, '/', codes.length);
    if (!process.env.IETT_STATIC_STORAGE_PATH) await pause(120);
  }
}

await Promise.all([collect(), collect()]);
const routes = codes.flatMap(code => index.get(code) ?? []);
if (!routes.length || codes.length !== source.manifest.counts.lines) throw Error('Incomplete source package.');
const current = await loadActiveIettStaticPackage();
if (current.usedFallback || current.pointer.manifestSha256 !== source.pointer.manifestSha256) throw Error('Source changed, rerun.');
const result = { version: source.version, routes };
await writeFile(new URL('../src/data/iett-line-index.snapshot.json', import.meta.url), JSON.stringify(result) + '\n');
console.log(source.version, index.size, 'lines', routes.length, 'directions');
