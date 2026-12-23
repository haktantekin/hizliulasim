import { requestCurrentPosition } from '../browserGeolocation.ts';
import { roadUrl } from '../maps/road-url.ts';
import { type FuelSnapshot, toStation, fuelMapPoint } from '../fuelStations.ts';
import { parkingLots, parkingMapPoint, type ParkingDirectory } from '../parking.ts';
import { decodeToiletEnvelope } from '../toilets/wire.ts';
import { hasDutyPharmacyCoordinates, type DutyPharmacyCollection } from '../transit/duty-pharmacies.ts';
import { formatTransitDistance, haversineDistanceMeters } from '../transit/distance.ts';
import type { TransitMapPoint } from '../transit/points.ts';
import type { Coordinate } from '../transit/contracts.ts';
import { buildDurakSlug } from '../slugify.ts';
import { fold, type Answer } from './types.ts';

export async function get<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
export function category(x: string) {
  if (/tuvalet|\bwc\b|lavabo/.test(x)) return 'toilet';
  if (/ispark|is park/.test(x)) return 'ispark';
  if (/otopark|park yeri|park edebil/.test(x)) return 'parking';
  if (/benzin|akaryakit|petrol|motorin|\blpg\b|yakit istasyon/.test(x)) return 'fuel';
  if (/eczane/.test(x)) return 'pharmacy';
  if (/durak|durag/.test(x) && /en yakin|yakinim|yakinlarda|cevrem|konumum/.test(x) && !/marmaray|metro/.test(x))
    return 'stop';
}
const directory = {
  toilet: ['Tuvaletler', '/tuvaletler'],
  ispark: ['İSPARK', '/otopark-ucretleri'],
  parking: ['Otoparklar', '/otopark-ucretleri'],
  fuel: ['Benzin istasyonları', '/benzin-istasyonlari'],
  pharmacy: ['Nöbetçi eczaneler', '/nobetci-eczaneler'],
  stop: ['İETT durakları', '/otobus-duraklari'],
};
type Kind = keyof typeof directory;
export function locate(signal: AbortSignal) {
  return new Promise<Coordinate>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('location'));
    requestCurrentPosition(
      navigator.geolocation,
      (p) => resolve([p.coords.latitude, p.coords.longitude]),
      reject,
      { timeout: 7000, maximumAge: 60000 },
      () => !signal.aborted,
    );
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}
export async function nearby(kind: Kind, x: string, signal: AbortSignal): Promise<Answer> {
  const [label, href] = directory[kind],
    links = [{ label, href }];
  const here = await locate(signal).catch(() => null);
  if (!here)
    return {
      outcome: 'location',
      text: 'Konumunu alamadım. Tarayıcıda konum iznini kontrol edebilir veya listeden arayabilirsin.',
      links,
    };
  const driving = kind === 'fuel' || kind === 'parking' || kind === 'ispark';
  let items: TransitMapPoint[] = [];
  let note = '';
  try {
    if (kind === 'stop') {
      const r = await get<{ durakKodu: string; durakAdi: string; distanceMeters: number }>(
        '/api/iett/yakin-durak?lat=' + here[0].toFixed(5) + '&lng=' + here[1].toFixed(5),
        signal,
      );
      if (r.distanceMeters > 5000)
        return { outcome: 'empty', text: '5 km içinde kayıtlı İETT durağı bulamadım.', links };
      return {
        text: r.durakAdi + ' · ' + r.durakKodu + '\nKuş uçuşu ' + formatTransitDistance(r.distanceMeters),
        choices: [r.durakKodu + ' durağından geçen hatlar', r.durakKodu + ' canlı varışlar'],
        links: [{ label: 'Durağı aç', href: '/otobus-duraklari/' + buildDurakSlug(r.durakAdi, r.durakKodu) }],
      };
    }
    if (kind === 'fuel') {
      const data = await get<FuelSnapshot>('/api/fuel-stations', signal);
      const flag = x.includes('lpg') ? 4 : x.includes('motorin') ? 2 : 0;
      items = data.stations
        .map(toStation)
        .filter((r) => !flag || r.flags & flag)
        .map(fuelMapPoint);
    } else if (kind === 'pharmacy') {
      const data = await get<DutyPharmacyCollection>('/api/transit/pharmacies', signal);
      items = data.pharmacies
        .filter(hasDutyPharmacyCoordinates)
        .filter((p) => p.dutyStatus !== 'upcoming' && (!p.endsAt || p.endsAt * 1000 > Date.now()))
        .map((p) => ({ ...p, address: [p.address, p.phone].filter(Boolean).join(' · ') }));
      note = 'Gitmeden önce telefonla nöbeti doğrula.';
    } else if (kind === 'toilet') {
      const data = decodeToiletEnvelope(await get('/api/toilets', signal));
      items = data.toilets
        .filter(
          (t) => (!x.includes('engelli') || t.wheelchair === 'yes') && (!x.includes('ucretsiz') || t.fee === 'no'),
        )
        .map((t) => ({
          name: t.name,
          id: t.id,
          latitude: t.lat,
          longitude: t.lng,
          address: [
            t.district,
            t.city,
            t.fee === 'yes' ? 'Ücretli' : t.fee === 'no' ? 'Ücretsiz' : '',
            t.access === 'customers'
              ? 'Müşterilere özel'
              : t.access === 'patients_visitors'
                ? 'Hasta ve ziyaretçilere özel'
                : '',
            t.accessNote,
            t.openingHours,
          ]
            .filter(Boolean)
            .join(' · '),
        }));
    } else {
      const data = await get<ParkingDirectory>('/api/parking', signal);
      items = parkingLots(data)
        .filter(
          (p) =>
            (kind !== 'ispark' || p.parkId != null) &&
            (!x.includes('bos yer') || (p.available ?? 0) > 0) &&
            (!x.includes('ucretsiz') || fold(p.fee) === 'ucretsiz'),
        )
        .map(parkingMapPoint);
      if (kind === 'ispark' && !data.ispark.length)
        return { outcome: 'error', text: 'İSPARK kayıtlarına şu anda ulaşılamıyor.', links };
      if (data.isparkAt)
        note =
          'İSPARK verisi · ' + new Date(data.isparkAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
    }
  } catch {
    return {
      outcome: 'error',
      text: label + ' verisine şu anda ulaşamadım. Listeden tekrar deneyebilirsin.',
      links,
    };
  }
  const nearest = items
    .map((p) => ({ p, d: haversineDistanceMeters(here, [p.latitude, p.longitude]) }))
    .filter((r) => r.d <= 10000)
    .sort((a, b) => a.d - b.d)
    .slice(0, 3);
  if (!nearest.length)
    return { outcome: 'empty', text: '10 km içinde bu aramayla eşleşen kayıt bulamadım.', links };
  return {
    text:
      label +
      ' · kuş uçuşu mesafe\n\n' +
      nearest
        .map(
          ({ p, d }, i) =>
            i + 1 + '. ' + p.name + ' · ' + formatTransitDistance(d) + (p.address ? '\n' + p.address : ''),
        )
        .join('\n\n') +
      (note ? '\n\n' + note : ''),
    links: [
      ...nearest.map(({ p }, i) => ({
        label: i + 1 + '. yol tarifi',
        href: roadUrl(p.latitude, p.longitude, p.name, driving ? 'driving' : 'walking'),
      })),
      ...links,
    ],
  };
}
