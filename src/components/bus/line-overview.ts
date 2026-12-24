import { BROKEN_DURAK_SLUGS } from '../../broken-redirects.ts';
import { getIettDirectionLabel, getIettServiceDisplayCode } from '../../lib/iett-route-variant-codes.ts';
import { buildDurakSlug, slugify } from '../../lib/slugify.ts';
import { repairTurkishMojibake } from '../../lib/textEncoding.ts';
import type { IETTDurakDetay } from '../../types/iett.ts';
import type { LinePageData } from './iett-page-data.ts';
import { lineDirections } from './line-directions.ts';
import { serviceClock } from './stop-line-info.ts';
import { stopLabel } from './stop-overview.ts';

const label = (value: string) => stopLabel(repairTurkishMojibake(value).replace(/\s+-\s+/gu, ' – '));
const days = [['C', 'Hafta içi'], ['I', 'Cumartesi'], ['P', 'Pazar']] as const;

// Bound the departure window by destination, not just direction. A short turn
// can finish much later than the last bus serving the advertised terminus.
function departures(code: string, direction: string, destination: string, schedules: LinePageData['schedules']) {
  const groups = schedules.filter(({ first }) => first.SYON === direction && first.SGUZERAH?.trim()
    && getIettServiceDisplayCode(first.SHATKODU, first.SGUZERAH) === code
    && label(first.GUZERGAH_ISARETI ?? '') === destination);
  for (const [day, dayName] of days) {
    let earliest = '';
    let latest = '';
    for (const { first, rest } of groups) {
      if (first.SGUNTIPI !== day) continue;
      for (const time of [first.DT, ...rest]) {
        if (!/^(?:[0-6]\d|7[01]):[0-5]\d$/u.test(time)) continue;
        if (!earliest || time < earliest) earliest = time;
        if (time > latest) latest = time;
      }
    }
    if (earliest) return { label: dayName, first: serviceClock(earliest), last: serviceClock(latest) };
  }
}

function stopLink(stop: IETTDurakDetay) {
  const name = repairTurkishMojibake(stop.DURAKADI).trim();
  const slug = buildDurakSlug(name, stop.DURAKKODU);
  const href = /^\d{1,12}$/u.test(stop.DURAKKODU) && slugify(name) && !BROKEN_DURAK_SLUGS.has(slug)
    ? '/otobus-duraklari/' + slug : undefined;
  return { name: stopLabel(name), href };
}

export function lineOverview(code: string, routeName: string, stops: readonly IETTDurakDetay[],
  schedules: LinePageData['schedules']) {
  const name = label(routeName);
  const directions = lineDirections(code, stops);
  const rows = directions.map(({ direction, stops: ordered, terminal }) => {
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    const ring = first.DURAKKODU === last.DURAKKODU;
    const headsign = ring ? name + ' (Ring)' : label(terminal);
    return {
      direction, kind: ring ? 'Ring' : getIettDirectionLabel(direction), count: ordered.length,
      origin: stopLink(first), destination: stopLink(ring ? ordered[1] : last), ring,
      departure: departures(code, direction, headsign, schedules),
    };
  });
  const counts = rows.map(row => row.kind + ' ' + row.count + ' durak').join(' · ');
  const ring = rows.find(row => row.ring);
  const detail = ring ? 'İkinci durak ' + ring.destination.name + '.' : 'Yönlere göre planlı kalkışlar ve güzergâh bilgileri.';
  const description = ['İstanbul İETT ' + code + ' ' + name + ' otobüs hattı.', counts && counts + '.', detail].filter(Boolean).join(' ');
  return { heading: name + ' Otobüs Saatleri ve Durakları', description, rows };
}

export type LineOverviewRow = ReturnType<typeof lineOverview>['rows'][number];
