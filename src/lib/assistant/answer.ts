import { isOperator, type Period } from '../regional.ts';
import { marmarayStations } from '../../data/transit/marmaray-stations.ts';
import { type Answer, type Context, type Line, type Direction, fold, key, weekDays } from './types.ts';
import { parse, filterLines, cities, matches, summarize } from './query.ts';
import { get, nearby, category } from './nearby.ts';
import { buildDurakSlug } from '../slugify.ts';
import { metroLinePath } from '../metroRoutes.ts';
import type {
  NearbyLiveDeparturesResponse,
  NearbyDeparturesResponse,
} from '../transit/nearby-departures-contract.ts';
import type { MetroLine, MetroStation } from '../../types/metro.ts';
import type { TransitMapPoint } from '../transit/points.ts';
import type { TransitItinerary } from '../transit/contracts.ts';
import { buildTransitPlannerUrl } from '../transit/share-url.ts';

type Query = ReturnType<typeof parse>;
const link = (label: string, href: string) => ({ label, href });
const localTime = (t: string) =>
  new Date(t).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
const distinct = (a: string[]) => [...new Set(a)];
const root = (city: string, mini: boolean) => (mini ? '/minibus-hatlari/' : '/otobus-hatlari/') + city;
const api = (city: string, mini: boolean) =>
  '/api/assistant?city=' + encodeURIComponent(city) + '&mode=' + (mini ? 'mini' : 'bus');

async function stopAnswer(code: string, q: Query, signal: AbortSignal): Promise<Answer> {
  const planned = code + ' planlı seferler';
  if (/canli|kac dk|dakika|varis|gelir/.test(q.x)) {
    try {
      const res = await get<NearbyLiveDeparturesResponse>(
        '/api/transit/nearby-departures/live?stopCodes=' + code,
        signal,
      );
      const first = res.stops[0];
      if (first?.status === 'available') {
        const rows = first.arrivals.filter((r) => !q.current.code || key(r.lineCode) === key(q.current.code));
        if (rows.length)
          return {
            topic: 'live',
            text:
              code +
              ' · Tahmini varışlar\n' +
              rows
                .slice(0, 8)
                .map((r) => localTime(r.estimatedAt) + ' · ' + r.lineCode + ' ' + r.direction)
                .join('\n') +
              '\nGüncelleme ' +
              localTime(first.updatedAt),
            choices: [planned],
          };
      }
    } catch (error) {
      if (error instanceof Error && error.message === '401')
        return {
          topic: 'live',
          outcome: 'login',
          text: 'Canlı tahmin için üye girişi gerekiyor. İstersen planlanan saatleri gösterebilirim.',
          choices: [planned],
        };
      return { topic: 'live', outcome: 'error', text: 'Canlı varışlara şu anda ulaşamadım.', choices: [planned] };
    }
    return { topic: 'live', outcome: 'empty', text: 'Bu durak için canlı tahmin yok.', choices: [planned] };
  }
  if (/saat|planli|sefer|kalk/.test(q.x)) {
    const r = await get<NearbyDeparturesResponse>('/api/transit/nearby-departures?stopCode=' + code, signal);
    const stop = r.stops.find((s) => s.stopCode === code);
    if (!stop) return { outcome: 'empty', text: 'Bu durak için tarife bulunamadı.' };
    return {
      outcome: stop.departures.length ? 'ok' : 'empty',
      text:
        stop.name +
        ' · Planlı geçişler\n' +
        (stop.departures
          .map(
            (l) =>
              localTime(l.departureAt) + ' · ' + l.lineCode + ' ' + l.direction + (l.cancelled ? ' · İptal' : ''),
          )
          .join('\n') || 'Yakında kalkış bulunamadı.') +
        (stop.cancellationsUnavailable ? '\nİptal bilgisi alınamadı.' : ''),
      choices: [code + ' canlı varışlar'],
    };
  }
  const lines = await get<{ hatKodu: string; yon: string }[]>('/api/iett/durak-hatlar?kod=' + code, signal);
  return {
    outcome: lines.length ? 'ok' : 'empty',
    text:
      code +
      ' · Duraktan geçen hatlar\n' +
      (distinct(lines.map((r) => r.hatKodu + ' · ' + r.yon)).join('\n') || 'Hat bulunamadı.'),
    choices: [planned, code + ' canlı varışlar'],
  };
}

type Stop = { name: string; stopCode: string; latitude: number; longitude: number };
const searchStops = (term: string, signal: AbortSignal) =>
  get<Stop[]>('/api/iett/durak?q=' + encodeURIComponent(term), signal);
async function route(terms: string[], signal: AbortSignal): Promise<Answer | undefined> {
  if (terms.length !== 2) return;
  const points = await Promise.all(
    terms.map(async (t) => {
      const stations = marmarayStations.find(([name]) => fold(name) === t);
      if (stations) return { name: stations[0] + ' Marmaray', latitude: stations[1], longitude: stations[2] };
      const records = await searchStops(t, signal);
      const exact = records.filter((r) => fold(r.name) === t);
      return exact.length === 1 ? exact[0] : undefined;
    }),
  );
  const [origin, destination] = points;
  if (!origin || !destination) return;
  const departureAt = new Date().toISOString(),
    preference = 'fastest',
    travelMode = 'transit';
  const href = buildTransitPlannerUrl({ origin, destination, departureAt, preference, travelMode });
  const res = await fetch('/api/transit/route', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originLat: origin.latitude,
      originLng: origin.longitude,
      destinationLat: destination.latitude,
      destinationLng: destination.longitude,
      departureAt,
      preference,
      travelMode,
    }),
  });
  const plan: TransitItinerary | undefined = res.ok ? (await res.json()).itineraries?.[0] : undefined;
  if (!plan) return;
  return {
    topic: 'directions',
    text:
      origin.name +
      ' → ' +
      destination.name +
      ' · yaklaşık ' +
      plan.durationMinutes +
      ' dk\n' +
      plan.steps
        .map((s) =>
          s.kind === 'ride'
            ? s.lineCode + ' · ' + s.board.name + ' → ' + s.alight.name
            : 'Yürü · ' + s.durationMinutes + ' dk',
        )
        .join('\n'),
    links: [link('Rotayı aç', href)],
  };
}

async function places(q: Query, signal: AbortSignal): Promise<Answer | undefined> {
  const { x, terms } = q;
  const train = x.includes('marmaray'),
    ferry = /vapur|feribot/.test(x);
  if (!terms.length && !train && !ferry) return;
  const fits = (name: string) => terms.every((t) => matches(name, t));
  if (!ferry && !/otobus|minibus|dolmus/.test(x)) {
    const stations = marmarayStations.map((r) => String(r[0]));
    const ids = terms.map((t) => stations.findIndex((n) => matches(n, t)));
    if (ids.length >= 2 && ids.every((i) => i >= 0) && ids[0] !== ids.at(-1)) {
      const a = ids[0],
        b = ids.at(-1)!;
      const seq = stations.slice(Math.min(a, b), Math.max(a, b) + 1);
      if (a > b) seq.reverse();
      return {
        topic: 'marmaray',
        text:
          'Marmaray · ' +
          (a < b ? 'Gebze' : 'Halkalı') +
          ' yönü · ' +
          Math.abs(a - b) +
          ' durak\n' +
          seq.join(' → '),
        links: [link('Raylı sistemler', '/rayli-sistemler')],
      };
    }
    if (train)
      return {
        topic: 'marmaray',
        text: 'Marmaray istasyonları\n' + stations.join(' → '),
        links: [link('Raylı sistemler', '/rayli-sistemler')],
      };
  }
  if ((ferry || terms.length > 1) && !/otobus|minibus|dolmus/.test(x)) {
    const found = await get<string[]>('/api/assistant?ferry=1', signal).catch(() => null);
    if (!found && ferry)
      return { topic: 'ferry', outcome: 'error', text: 'Vapur bilgilerine şu anda ulaşamıyorum.' };
    const paths = (found || []).filter(fits).sort((a, b) => a.split('-').length - b.split('-').length);
    if (ferry || paths.length)
      return {
        topic: 'ferry',
        outcome: paths.length
          ? /sefer|saat|kalk/.test(x)
            ? 'unsupported'
            : 'ok'
          : terms.length >= 2
            ? 'unknown'
            : 'clarify',
        text: paths.length
          ? 'Vapur güzergâhları · sefer durumunu kontrol et\n' + paths.slice(0, 5).join('\n')
          : 'İki iskele adı yazabilir misin?',
        links: [link('Vapur hatları', '/vapur-hatlari/istanbul')],
      };
  }
  if (/durak|durag/.test(x) && !x.includes('kac durak')) {
    const found = await searchStops(terms.join(' '), signal);
    if (found.length)
      return {
        outcome: 'clarify',
        topic: 'stopLines',
        text: 'Hangi İETT durağı?',
        choices: found.slice(0, 4).map((r) => r.stopCode + ' durağından geçen hatlar'),
        links: found
          .slice(0, 4)
          .map((r) =>
            link(r.name + ' · ' + r.stopCode, '/otobus-duraklari/' + buildDurakSlug(r.name, r.stopCode)),
          ),
      };
  }
  if (!/otobus|minibus|dolmus/.test(x)) {
    const guides = await get<{ points: TransitMapPoint[] }>('/api/transit/points?layer=guides', signal).catch(
      () => null,
    );
    const hit = guides?.points.filter((g) => g.href?.startsWith('/ulasim-rehberi/') && fits(g.name)).slice(0, 4);
    if (hit?.length) {
      let text = 'Ulaşım rehberinde bulduklarım';
      if (hit.length === 1) {
        const records = await get<{ id: number; excerpt?: { rendered: string } }[]>(
          '/api/wp/proxy?endpoint=posts&include=' + encodeURIComponent(hit[0].id) + '&_fields=id,excerpt',
          signal,
        ).catch(() => []);
        const excerpt = records.find((r) => String(r.id) === String(hit[0].id))?.excerpt?.rendered;
        if (excerpt) {
          const raw = excerpt
            .replace(/<[^>]*>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&#8217;/g, '’')
            .replace(/\s+/g, ' ')
            .trim();
          const brief = raw.split(/(?:Nerede\?|\[&hellip;\])/)[0].slice(0, 420);
          const end = brief.lastIndexOf('.');
          if (end > 35) text = brief.slice(0, end + 1);
        }
      }
      return { topic: 'guide', text, links: hit.map((g) => link(g.name, g.href!)) };
    }
  }
}

async function lineAnswer(
  q: Query,
  signal: AbortSignal,
  mini: boolean,
  pageId?: string,
): Promise<Answer | undefined> {
  const { city, current, terms } = q,
    url = api(city, mini);
  const all = await get<Line[]>(url, signal);
  let lines = pageId
    ? all.filter((l) => l.href.split('/').at(-1)?.toLowerCase() === pageId.toLowerCase())
    : filterLines(all, current.code, terms);
  let dirs: Direction[] | undefined;
  if (!all.length && !mini && !isOperator(city) && city !== 'istanbul') {
    const period = await get<Period | null>(url + '&calendar=1', signal);
    if (period) {
      const feed = await (await import('./community.ts')).directory(city, signal, period);
      lines = filterLines(
        feed.map((l) => ({ code: String(l.short), name: l.long, id: String(l.id), href: root(city, false) })),
        current.code,
        terms,
      );
      const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10).replaceAll('-', '');
      if (lines.length === 1)
        dirs = feed
          .find((l) => String(l.id) === lines[0].id)
          ?.directions.map((d) => ({
            name: d.stops.at(-1)?.name || 'Hat',
            stops: d.stops.map((s) => s.name),
            days:
              today < period.start || today > period.end
                ? {}
                : Object.fromEntries(weekDays.map((day, i) => [day, d.week[i]])),
          }));
    }
  }
  if (!lines.length) return;
  current.mode = mini ? 'mini' : 'bus';
  current.places = lines.map((l) => l.name);
  if (lines.length > 1 || (!pageId && !current.code && !terms.length)) {
    return {
      outcome: 'clarify',
      text:
        cities[city] +
        ' · ' +
        lines.length +
        ' eşleşme. ' +
        (current.code ? 'Semt veya güzergâhı belirtir misin?' : 'Hangi hattı arıyorsun?'),
      choices: distinct(lines.map((l) => l.code).filter(Boolean))
        .slice(0, 4)
        .map((code) => cities[city] + ' ' + code + (mini ? ' minibüs' : '') + ' saatleri')
        .filter(() => !current.code),
      links: lines.slice(0, 6).map((l) => link([l.code, l.name].filter(Boolean).join(' · '), l.href)),
    };
  }
  const l = lines[0];
  current.code = l.code || current.code;
  current.publicCode = l.code;
  const links = [link('Hat ayrıntıları', l.href)];
  if (/kac dakika|kac dk|ne zaman gelir|canli|nerede/.test(q.x))
    return {
      topic: 'live',
      outcome: city === 'istanbul' && !mini ? 'clarify' : 'unsupported',
      text:
        l.name +
        '\n' +
        (city === 'istanbul' && !mini
          ? 'Durak kodunu da yazar mısın? Canlı varış için giriş gerekiyor.'
          : 'Canlı konum bilgisi için hat ayrıntılarına bakabilirsin.'),
      links,
      choices: city === 'istanbul' && !mini ? ['En yakın durak'] : [],
    };
  if (!dirs) {
    try {
      dirs = await get<Direction[]>(url + '&id=' + encodeURIComponent(l.id), signal);
    } catch {
      return { outcome: 'error', text: 'Hat verilerine şu anda ulaşamadım.', links };
    }
  }
  current.places.push(...dirs.map((d) => d.name));
  return summarize(l, dirs, q);
}

export async function answer(
  input: string,
  previous: Context,
  signal: AbortSignal,
  path = '',
): Promise<{ reply: Answer; context: Context }> {
  const q = parse(input, previous);
  const page = path.match(/^\/(otobus|minibus)-hatlari\/(?:([a-z]+)\/)?([^/]+)$/);
  if (page && ((!q.explicit && !previous.code) || input.startsWith('Bu hattın'))) {
    const city = page[2] || page[3];
    q.city = q.current.city = Object.hasOwn(cities, city) ? city : 'istanbul';
  }
  const { x, city, current, stop, terms } = q;
  const finish = (reply: Answer, context = current) => ({ reply, context });
  if (page && input.startsWith('Bu hattın')) {
    const mini = page[1] === 'minibus';
    q.terms = [];
    const hit = await lineAnswer(q, signal, mini, page[3]);
    if (hit) return finish(hit);
    return finish({
      outcome: 'unknown',
      text: 'Bu sayfadaki hattı ayırt edemedim. Hat kodunu ve şehri yazar mısın?',
    });
  }
  const kind = category(x);
  if (kind && !stop) return finish(await nearby(kind, x, signal), { city });
  if (stop) {
    if (!current.code && previous.code && !previous.stop && /^\d+$/.test(x)) {
      current.code = previous.code;
      current.publicCode = previous.publicCode;
      q.x += ' canli';
    }
    current.stop = stop;
    return finish(await stopAnswer(stop, q, signal));
  }
  if (city === 'istanbul' && current.code && /^(m|t|f|tf)\d+[a-z]?$/i.test(current.code) && q.mode !== 'mini') {
    const code = current.code;
    const line = (await get<MetroLine[]>('/api/metro', signal)).find((l) => key(l.Name) === key(code));
    if (line) {
      current.publicCode = line.Name;
      const stations = await get<MetroStation[]>('/api/metro/istasyonlar?hatId=' + line.Id, signal);
      const names = stations
        .filter((s) => s.IsActive !== false)
        .sort((a, b) => a.Order - b.Order)
        .map((s) => s.Name);
      return finish({
        topic: /sefer|saat|kalk/.test(x) ? 'schedule' : 'rail',
        outcome: /sefer|saat|kalk/.test(x) ? 'unsupported' : names.length ? 'ok' : 'empty',
        text:
          line.Name +
          ' · ' +
          (line.IsActive ? 'İstasyonlar' : 'Kaynakta pasif') +
          '\n' +
          names.join(' → ') +
          '\nGün ve yöne göre saatleri hat sayfasından kontrol et.',
        links: [link('Hat ayrıntıları', metroLinePath(line.Name))],
      });
    }
  }
  if ((!current.code || x.includes('avm')) && city === 'istanbul' && q.mode !== 'mini') {
    const hit = await places(q, signal);
    if (hit) return finish(hit);
  }
  if (!terms.length && !current.code && !q.explicit)
    return finish({
      outcome: 'unknown',
      text: 'Bir hat kodu, durak veya iki yer adı yazabilir misin? Şehir belirtmezsen İstanbul’da ararım.',
      choices: ['Yakınımdaki tuvalet', 'En yakın durak', '500T son sefer'],
    });
  const mini = q.mode === 'mini';
  const first = await lineAnswer(q, signal, mini);
  if (first) return finish(first);
  if (!mini && !/otobus|iett/.test(x)) {
    const alternative = await lineAnswer(q, signal, true);
    if (alternative) return finish(alternative);
  }
  if (city === 'istanbul' && !current.code && !mini) {
    const r = await route(terms, signal).catch(() => undefined);
    if (r) return finish(r);
  }
  return finish({
    outcome: 'unknown',
    text:
      cities[city] +
      ' için kesin bir eşleşme bulamadım. Şehri ve hat kodunu ya da durak adlarını birlikte yazabilir misin?',
    links: [link('Hatları incele', root(city, mini)), link('Yol tarifi', '/yol-tarifi')],
  });
}
