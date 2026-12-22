import { getEgoBusLine } from '@/services/ego-bus';
import { getAdanaBusLine } from '@/services/adana-bus';
import { getEshotBusLine } from '@/services/eshot-bus';
import {getGaziantepLine} from '@/services/gaziantep';
import gaziantepIndex from '@/data/gaziantep-index.json';
import { getKonyaBusLine } from '@/services/konya-bus';
import { getEskisehirBusLine } from '@/services/eskisehir-bus';
import { getMetroSnapshot } from '@/services/metro';
import { getIettDirectionLabel, iettHospitalVariantCode } from '@/lib/iett-route-variant-codes';
import { formatIettFreshness } from '@/lib/iett-static/presentation';
import { lineSnapshot } from '@/components/bus/iett-page-cache';
import { routeCode } from '@/components/bus/iett-page-data';
import { getIett19vPatterns, groupIettRouteSchedules, hospitalRouteName } from '@/components/bus/bus-route-variants';
import { EGO_SERVICE_DAYS } from '@/lib/egoBus';
import { eskisehirLineLabel } from '@/lib/eskisehirBus';
import { withEgoDepartures } from '@/app/otobus-hatlari/ankara/[hatKodu]/ankaraSchedule';
import { formatDeparture } from '@/app/otobus-hatlari/izmir/[hatKodu]/izmirSchedule';
import { fetchMinibusLineDetail, fetchMinibusRoute } from '@/services/minibus';
import { ankaraMinibusDetail } from '@/lib/ankaraMinibus';
import { izmirMinibusUpdatedAt } from '@/lib/izmirMinibus';
import { getSupportedMinibusCity } from '@/lib/minibusData';
import { minibusLineHeading } from '@/lib/minibusDetailHeadings';
import { filterMinibusLinesForDistrict } from '@/lib/minibusDirectory';
import { publicOrigin } from '@/lib/agentPaths';

const dayNames: Record<string, string> = {
  C: 'Hafta içi', I: 'Cumartesi', CT: 'Cumartesi', P: 'Pazar',
  weekday: 'Hafta içi', saturday: 'Cumartesi', sunday: 'Pazar',
};
function timetable(label: string, times: string[]) {
  return times.length ? `- ${dayNames[label] ?? label} — ${times.join(', ')}` : '';
}
function stops(names: string[]) {
  return names.length ? 'Duraklar\n\n' + names.map((item, i) => `${i + 1}. ${item}`).join('\n') : '';
}
function section(title: string, ...lines: (string | null | undefined)[]) {
  return [title, ...lines.filter(Boolean)].join('\n\n');
}

async function istanbul(slug: string) {
  const code = routeCode(slug);
  if (!code || slug !== code.toLocaleLowerCase('tr-TR')) return null;
  const line = await lineSnapshot(code);
  if (!line) return null;
  const rows = line.schedules.flatMap(({ first, rest }) => [first, ...rest.map(DT => ({ ...first, DT }))]);
  const variants = getIett19vPatterns(code, rows);
  const directions = variants.length ? variants : [...new Set(line.stops.map(stop => stop.YON))].map(direction => {
    const ordered = line.stops.filter(s => s.YON === direction).sort((a, b) => a.SIRANO - b.SIRANO);
    return { direction, title: ordered[0]?.YON_ADI, stops: ordered };
  });
  const groups = groupIettRouteSchedules(rows, true);
  return section(`# İstanbul ${code} otobüs hattı`,
    code === iettHospitalVariantCode ? hospitalRouteName : line.line.SHATADI,
    formatIettFreshness(line.freshness),
    groups.length ? '## Planlanan kalkışlar' : 'Planlanan kalkış bilgisi bulunmuyor.',
    ...groups.map(g => timetable(`${dayNames[g.dayType] ?? g.dayType} · ${getIettDirectionLabel(g.direction)} · ${g.routeName}`, g.times)),
    ...directions.map(d => section(`## ${getIettDirectionLabel(d.direction)} · ${d.title ?? ''}`,
      stops(d.stops.map(s => `${s.DURAKADI} (${s.DURAKKODU})`)))));
}

export async function bus(city: string, slug?: string) {
  if (!slug) return istanbul(city);
  if (city === 'gaziantep') {
    const line = getGaziantepLine(slug);
    if (!line) return null;
    return section('# Gaziantep '+line.code+' · '+line.name, 'GAZİULAŞ haftalık planı · '+gaziantepIndex.date,
      ...line.directions.map(d=>section('## '+d.stops[0].name+' → '+d.stops.at(-1)?.name,
        ...d.week.map((times,i)=>timetable(['Hafta içi','Cumartesi','Pazar'][i],times)),
        stops(d.stops.map(s=>s.name)))));
  }
  if (city === 'ankara') {
    const line = await getEgoBusLine(slug);
    if (!line) return null;
    const detail = await withEgoDepartures(line);
    return section(`# Ankara ${line.code} · ${line.name}`, detail.scheduleNote,
      ...detail.departures.map((times, i) => timetable(EGO_SERVICE_DAYS[i], times)),
      stops(line.stops.map(s => s.name)));
  }
  if (city === 'eskisehir') {
    const line = await getEskisehirBusLine(slug);
    if (!line) return null;
    return section(`# Eskişehir ${eskisehirLineLabel(line)} · ${line.name}`,
      line.updatedAt && 'Güncelleme ' + line.updatedAt, ...line.notes,
      ...line.directions.map(d => section('## ' + d.name,
        ...d.schedules.map(s => timetable(s.label, s.departures.map(t => t.time + (t.note ? ` (${t.note})` : '')))),
        d.route.join(' → '))));
  }
  if (city === 'adana') {
    const line = await getAdanaBusLine(slug);
    if (!line) return null;
    return section(`# Adana ${line.code} · ${line.name}`, 'Güncelleme ' + line.updatedAt,
      ...line.directions.map(d => section('## ' + d.name,
        d.notice && d.notice.title + ' ' + d.notice.description,
        ...Object.entries(d.schedules).map(([day, entries]) => timetable(day, entries.map(t =>
          [t.time, t.stopName, t.note].filter(Boolean).join(' ')))),
        stops(d.stops.map(s => s.name)))));
  }
  const line = city === 'konya' ? await getKonyaBusLine(slug) : await getEshotBusLine(slug);
  if (!line) return null;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date());
  return section(`# ${city === 'konya' ? 'Konya' : 'İzmir'} ${line.code} · ${line.name}`,
    ...line.directions.map(d => section(`## ${d.destination} yönü`,
      ...Object.keys(d.departures).filter(date => date >= today).sort().slice(0, 7)
        .map(date => timetable(date, d.departures[date].map(formatDeparture))),
      stops(d.stops.map(s => s.name)))));
}

export async function rail(code: string) {
  const { lines, stations, fetchedAt } = await getMetroSnapshot();
  const line = lines.find(l => l.Name === code);
  if (!line) return null;
  const names = stations.filter(s => s.LineId === line.Id).sort((a, b) => a.Order - b.Order).map(s => s.Name);
  return section(`# İstanbul ${code} hattı`, 'Veri tarihi ' + fetchedAt,
    'İlk ve son kalkışlar yöne ve güne göre değişebilir. Yolculuktan önce Metro İstanbul üzerinden kontrol edin.',
    names.length ? '## Hattın istasyonları\n\n' + names.map(name => '- ' + name).join('\n') : '');
}

function izmirFares(fares: { label: string; amount: number }[]) {
  const prices = new Map<string, Set<number>>();
  for (const { label, amount } of fares) {
    if (!prices.has(label)) prices.set(label, new Set());
    prices.get(label)?.add(amount);
  }
  return Array.from(prices, ([label, amounts]) => label + ' — ' +
    (amounts.size === 1 ? [...amounts][0].toLocaleString('tr-TR') + ' TL' : 'Tarifede farklı tutarlar var. Araçta teyit edin.'));
}

export async function minibus(citySlug: string, slug: string) {
  const city = getSupportedMinibusCity(citySlug);
  if (!city) return null;
  const { route, lines } = await fetchMinibusRoute(citySlug, slug);
  if (route.kind === 'district' && lines) {
    const links = filterMinibusLinesForDistrict(lines, route.district)
      .map(l => `- [${l.name}](${publicOrigin}/minibus-hatlari/${citySlug}/${l.slug}.md)`);
    return section(`# ${city.name} · ${route.district.name} minibüs hatları`, links.join('\n'));
  }
  if (route.kind !== 'line' || route.line.slug !== slug) return null;
  const { line } = route;
  const title = `# ${city.name} · ${minibusLineHeading(line, city.slug)}`;
  if (citySlug === 'ankara' || citySlug === 'izmir') {
    const detail = citySlug === 'ankara' ? ankaraMinibusDetail(slug)
      : (await import('@/lib/izmirMinibusDetails')).getIzmirMinibusDetail(line.code);
    if (!detail) return null;
    return section(title, 'Veri tarihi ' + ('syncedAt' in detail ? detail.syncedAt : izmirMinibusUpdatedAt),
      'İlçeler — ' + detail.districts.map(d => d.name).join(', '),
      ...('routes' in detail ? detail.routes.map(r => [r.direction, r.title, r.description].filter(Boolean).join(' · ')) : []),
      ...('fares' in detail ? izmirFares(detail.fares) : []),
      'Doğrulanmış kalkış saatleri ve durak listesi bulunmuyor.');
  }
  const data = await fetchMinibusLineDetail(line);
  if (!data) return section(title, 'Güncel hat ayrıntıları alınamadı.');
  const { schedule, details } = data;
  return section(title, details.routeName, data.syncedAt && 'Veri tarihi ' + data.syncedAt,
    timetable('Hafta içi gidiş', schedule.weekdayOutbound), timetable('Hafta içi dönüş', schedule.weekdayReturn),
    timetable('Hafta sonu gidiş', schedule.weekendOutbound), timetable('Hafta sonu dönüş', schedule.weekendReturn),
    data.stopsVerified ? stops(data.stops.map(s => s.name)) : 'Durak listesi doğrulanamadı.');
}
