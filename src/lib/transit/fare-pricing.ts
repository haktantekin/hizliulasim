import {
  airportMetro, bidirectionalBusIntegrations, cardColumn, ferryPairs, ferryTransfers, fixedBus, islandFerry,
  marmaray, metrobus, minibusDistanceBands, standard, transfers, unverifiedIntegrationGates, zonalBus,
  type CardAmounts, type FareTier,
} from '../../data/transit/istanbul-fares.ts';
import { findMinibusFarePair, type MinibusFareTariff } from '../minibusFare.ts';
import type { FareCard, FarePreference, FareRide, FareRoute, PricedFareRoute } from './fare-contract.ts';

const dayMinutes = 24 * 60;
const transferWindowMinutes = 120;
const repeatWindowMinutes = 30;
const maxTransfers = 5;
const verifiedMetroLines = /^(?:M(?:1[AB]|[2-9])|T[1-5]|F[124]|TF[12])$/;
const islands = new Set(['KINALIADA', 'BURGAZADA', 'HEYBELIADA', 'BUYUKADA', 'SEDEFADASI', 'ADALAR']);

export function normalizeFareName(value: string): string {
  return value.toLocaleUpperCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Z0-9]+/g, ' ').trim();
}

export function fareLineCode(value: string): string {
  return value.toLocaleUpperCase('tr-TR').normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '');
}

export function fareStopName(value: string): string {
  return normalizeFareName(value.replace(/\([^)]*\)/g, ' ')).replace(
    /(?: (?:ISKELESI?|ISTASYONU|METROSU?|MARMARAY|DURAGI|METROBUSU?))+$/u, '',
  );
}

const knownBusFares = new Map(fixedBus.flatMap(({ codes, amounts }) => codes.map((code) => [fareLineCode(code), amounts] as const)));
const knownFerries = new Map(ferryPairs.map(([a, b, amounts]) => [pairKey(a, b), amounts]));

function pairKey(a: string, b: string): string {
  return [fareStopName(a), fareStopName(b)].sort().join('|');
}

function tariffLineCode(ride: FareRide): string {
  const code = fareLineCode(ride.line.split(' (')[0]);
  return code === '19V1' ? '19V' : code;
}

function boardingPointName(ride: FareRide): string {
  return fareStopName(ride.board).replace(/ (?:METRO|TRAMVAYI?|FUNICULER)$/u, '');
}

function sameBoardingPoint(first: FareRide, second: FareRide): boolean {
  const firstId = first.stopIds?.[0];
  const secondId = second.stopIds?.[0];
  if (firstId && firstId === secondId) return true;
  const firstName = boardingPointName(first);
  if (!firstName || firstName !== boardingPointName(second)) return false;
  const atZeytinburnu = firstName === 'ZEYTINBURNU' && [first.vehicle, second.vehicle]
    .every((vehicle) => vehicle === 'metrobus' || vehicle === 'metro' || vehicle === 'tram');
  return atZeytinburnu || !firstId || !secondId || first.vehicle !== 'bus' || second.vehicle !== 'bus';
}

function integrationListed(groups: readonly [readonly string[], readonly string[]][], first: string, second: string): boolean {
  return groups.some(([a, b]) => (a.includes(first) && b.includes(second)) || (a.includes(second) && b.includes(first)));
}

function integratedTransfer(first: FareRide, second: FareRide, local: boolean): 'confirmed' | 'unverified' | undefined {
  const from = normalizeFareName(tariffLineCode(first));
  const to = normalizeFareName(tariffLineCode(second));
  const busPair = first.vehicle === 'bus' && second.vehicle === 'bus'
    && integrationListed(bidirectionalBusIntegrations, from, to);
  const iettPair = local || [first, second].every((trip) => normalizeFareName(trip.operator ?? '').startsWith('IETT'));
  if (busPair && iettPair && first.stopIds?.[1] && first.stopIds[1] === second.stopIds?.[0]
    && !isNight(first) && !isNight(second)) return 'confirmed';
  if (busPair || integrationListed(unverifiedIntegrationGates, from, to)) return 'unverified';
  return undefined;
}

function ferryTariffKind(ride: FareRide, local: boolean): 'city' | 'island' | 'harem' | undefined {
  if (ride.vehicle !== 'ferry' || /\b(?:ADA|DENIZ) TAKSI\b/u.test(normalizeFareName(ride.line))) return undefined;
  const operator = normalizeFareName(ride.operator ?? '');
  const isIdo = /^IDO(?: |$)|\bISTANBUL DENIZ OTOBUSLERI\b/u.test(operator);
  if ((isIdo || !operator) && pairKey(ride.board, ride.alight) === pairKey('Sirkeci', 'Harem')) return 'harem';
  if (!((local && !operator) || /\bSEHIR HATLARI\b/u.test(operator))) return undefined;
  return [ride.board, ride.alight].some((stop) => islands.has(fareStopName(stop))) ? 'island' : 'city';
}

function tierAmounts(tiers: readonly FareTier[], stopCount: number): CardAmounts | undefined {
  if (!Number.isSafeInteger(stopCount) || stopCount < 1) return undefined;
  return tiers.find(([maximum]) => stopCount <= maximum)?.[1];
}

function isNight(ride: FareRide) {
  const time = ride.boardingMinute % dayMinutes;
  return time >= 30 && time < 330;
}

function getMinibusAmount(ride: FareRide, tariff: MinibusFareTariff | null | undefined): number | null {
  if (!tariff) return null;
  // Only K–12 students qualify for the separate minibüs fare. A student
  // İstanbulkart by itself does not establish this eligibility.
  const fareStop = (name: string) => {
    const normalized = normalizeFareName(name);
    if (fareLineCode(ride.line) === 'A31') {
      if (normalized === 'BAKIRKOY ANA DURAK ZUHURATBABA') return 'BAKIRKOY';
      if (normalized === '4 CADDESI' || normalized === 'IKITELLI BUYUK CAMI ONU 4 CADDE') return 'IKITELLI ORGANIZE SAN';
    }
    return normalized;
  };
  const pair = findMinibusFarePair(tariff.entries.map((entry) => ({
    ...entry, boarding: normalizeFareName(entry.boarding), alighting: normalizeFareName(entry.alighting),
  })), fareStop(ride.board), fareStop(ride.alight));
  if (pair) return Math.round(pair.fareTry * 100);
  if (tariff.entries.length === 0 && tariff.flatFares.length === 1) {
    return Math.round(tariff.flatFares[0].fareTry * 100);
  }
  return null;
}

function amountsForRide(ride: FareRide, column: number, local: boolean, transfer?: number, fromFerry = false): {
  amountKurus: number | null; note?: string; usedTransfer?: boolean;
} {
  const code = tariffLineCode(ride);
  const operator = normalizeFareName(ride.operator ?? '');
  const estimate = (amounts: CardAmounts | undefined, note?: string, multiplier = 1) => ({
    amountKurus: amounts ? Math.round(amounts[column] * multiplier) : null, note,
  });
  const pricedRide = (amounts: CardAmounts, note?: string) =>
    isNight(ride) ? estimate(amounts, 'Gece tarifesi', 2) : estimate(amounts, note);
  const hasLateExit = (limit: number) => ride.alightingMinute !== undefined && ride.alightingMinute - ride.boardingMinute > limit;
  const ordinary = () => {
    if (transfer === undefined) return pricedRide(standard);
    const amounts = transfers[Math.min(transfer, 2)];
    const fare = fromFerry && !isNight(ride) ? estimate(amounts, 'Vapur sonrası aktarma indirimi', 0.5)
      : pricedRide(amounts, 'Aktarma tarifesi');
    return { ...fare, usedTransfer: true };
  };

  if (ride.vehicle === 'metrobus') {
    if (!local && !operator.startsWith('IETT')) return estimate(undefined, 'İşletmecinin tarifesi doğrulanamadı');
    const exitMinute = (ride.alightingMinute ?? ride.boardingMinute) % dayMinutes;
    const night = exitMinute >= 60 && exitMinute < 360;
    const late = hasLateExit(120);
    return estimate(night || late ? metrobus.at(-1)?.[1] : tierAmounts(metrobus, ride.stopCount),
      night ? 'Gece saatlerinde iade yok' : late ? 'İade süresi aşıldı' : 'Çıkışta iade sonrası');
  }
  if (ride.vehicle === 'marmaray') {
    const boarding = fareStopName(ride.board);
    const sameStation = ride.stopIds ? ride.stopIds[0] === ride.stopIds[1] : Boolean(boarding) && boarding === fareStopName(ride.alight);
    const late = hasLateExit(240);
    const amounts = sameStation || late ? marmaray.at(-1)?.[1] : tierAmounts(marmaray, ride.stopCount);
    return amounts ? pricedRide(amounts, sameStation ? 'Aynı istasyondan çıkışta iade yok' : late ? 'İade süresi aşıldı' : 'Çıkışta iade sonrası')
      : estimate(undefined, 'Marmaray istasyon sayısı doğrulanamadı');
  }
  if (code === 'M11' && (ride.vehicle === 'metro' || ride.vehicle === 'rail')) {
    if (transfer !== undefined) return { ...estimate(undefined, 'M11 aktarma tutarı doğrulanamadı'), usedTransfer: true };
    const amounts = tierAmounts(airportMetro, ride.stopCount);
    return amounts ? pricedRide(amounts, 'Çıkışta iade sonrası') : estimate(undefined, 'M11 istasyon sayısı doğrulanamadı');
  }
  if (code === 'T6' && (ride.vehicle === 'tram' || ride.vehicle === 'rail')) return pricedRide(marmaray[0][1]);
  if (ride.vehicle === 'ferry') {
    const kind = ferryTariffKind(ride, local);
    if (!kind) return estimate(undefined, 'Vapur işletmecisinin tarifesi doğrulanamadı');
    const amounts = kind === 'island' ? islandFerry : knownFerries.get(pairKey(ride.board, ride.alight));
    if (!amounts) return estimate(undefined, 'Bu iskele çiftinin tarifesi doğrulanamadı');
    if (transfer !== undefined && kind !== 'island') {
      const fee = ferryTransfers[Math.min(transfer, 2)];
      const fare = isNight(ride) ? estimate(fee, 'Gece tarifesi', 2) : estimate(fee, 'Vapur aktarma indirimi', 0.5);
      return { ...fare, usedTransfer: true };
    }
    return pricedRide(amounts);
  }
  if (ride.vehicle === 'bus') {
    if (!local && !operator.startsWith('IETT')) return estimate(undefined, 'İşletmecinin tarifesi doğrulanamadı');
    if (!code) return estimate(undefined, 'Hat kodu bulunamadı');
    if (zonalBus.has(code) || /^(?:139[A-Z]?|300[A-Z]?|303[A-Z]?|304[A-Z]?|401[A-Z]?|404[A-Z]?|448[A-Z]?|AD[1-9])$/u.test(code)) {
      return estimate(undefined, 'Hat kesimine göre tarife değişiyor');
    }
    const special = knownBusFares.get(code);
    if (special) return pricedRide(special, 'Hatta özel tarife');
    if (!(code === 'UK' || /^[A-ZÇĞİÖŞÜ]{0,3}\d{1,3}[A-ZÇĞİÖŞÜ]{0,3}$/u.test(code)) || /^(?:H\d|HVL\d|SG\d)/u.test(code)) {
      return estimate(undefined, 'Bu otobüs hattının tarifesi doğrulanamadı');
    }
    return ordinary();
  }
  if (verifiedMetroLines.test(code) && ['metro', 'tram', 'funicular', 'cable_car'].includes(ride.vehicle)) {
    if (!local && !operator.startsWith('METRO ISTANBUL') && !operator.startsWith('IETT')) {
      return estimate(undefined, 'İşletmecinin tarifesi doğrulanamadı');
    }
    return ordinary();
  }
  return estimate(undefined, 'Bu hattın tarifesi doğrulanamadı');
}

export function priceFareRoute(route: FareRoute, card: FareCard,
  minibuses: ReadonlyMap<string, MinibusFareTariff | null>): PricedFareRoute {
  let firstBoarding: number | undefined;
  let transfersUsed = 0;
  let previous: FareRide | undefined;
  const boardingHistory: FareRide[] = [];
  const local = route.source === 'local';
  let total = 0;
  let complete = true;
  const fares = route.rides.map((ride, index) => {
    if (ride.vehicle === 'minibus') {
      const tariff = minibuses.get(ride.line);
      const exact = getMinibusAmount(ride, tariff);
      // Regional and variant-specific tariffs can depart from the general table.
      // Use a distance estimate only when the line's published examples all match it.
      const bandAmount = (meters: number) => minibusDistanceBands.find(([limit]) => meters <= limit)?.[1];
      const routeDistance = ride.distanceMeters;
      const estimated = exact === null && routeDistance && routeDistance > 0 && tariff?.entries.length
        && tariff.flatFares.length === 0
        && tariff.entries.every((entry) => Math.round(entry.fareTry * 100) === bandAmount(entry.distanceKm * 1000))
        ? bandAmount(routeDistance) : undefined;
      const amountKurus = exact ?? estimated ?? null;
      if (amountKurus === null) complete = false;
      else total += amountKurus;
      const note = estimated !== undefined ? 'Hat tarifesine göre tahmini minibüs ücreti'
        : amountKurus === null ? 'Bu durak çiftinin minibüs tarifesi doğrulanamadı' : 'Minibüs tam ücreti';
      return { amountKurus, note, ...(estimated !== undefined && { estimated: true }) };
    }

    const at = ride.boardingMinute;
    if (firstBoarding === undefined || at - firstBoarding > transferWindowMinutes) {
      firstBoarding = at;
      transfersUsed = 0;
      previous = undefined;
    }
    const matchingBoarding = boardingHistory.findLast((trip) => sameBoardingPoint(trip, ride));
    boardingHistory.push(ride);
    const minutesSinceMatch = matchingBoarding ? at - matchingBoarding.boardingMinute : Infinity;
    const repeatedLocation = minutesSinceMatch <= transferWindowMinutes;
    const transfer = previous && !repeatedLocation && transfersUsed < maxTransfers ? transfersUsed : undefined;
    const fromFerry = previous !== undefined && Boolean(ferryTariffKind(previous, local)) && !isNight(previous);
    const integration = previous && previous === route.rides[index - 1] && transfer !== undefined
      ? integratedTransfer(previous, ride, local) : undefined;
    const restrictedRepeat = card !== 'full' && matchingBoarding && minutesSinceMatch < repeatWindowMinutes
      && (ride.vehicle !== 'bus' || tariffLineCode(ride) === tariffLineCode(matchingBoarding));
    let estimate = amountsForRide(ride, cardColumn[card], local, transfer, fromFerry);
    if (restrictedRepeat) estimate = { amountKurus: null, note: 'Aynı noktada 30 dakika içindeki indirimli biniş doğrulanamadı' };
    else if (integration === 'confirmed') estimate = { amountKurus: 0, note: 'Ücretsiz entegrasyon', usedTransfer: true };
    else if (integration === 'unverified') estimate = { amountKurus: null, note: 'Ücretsiz entegrasyon noktası veya yönü doğrulanamadı', usedTransfer: true };
    else if (previous && repeatedLocation && !estimate.note) estimate.note = 'Aynı noktada aktarma uygulanmaz';
    const { usedTransfer, ...fare } = estimate;
    if (fare.amountKurus === null) complete = false;
    else total += fare.amountKurus;
    if (usedTransfer) transfersUsed++;
    previous = ride;
    return fare;
  });
  return { ...route, fares, totalKurus: complete ? total : null };
}

export function rankFareRoutes(routes: readonly PricedFareRoute[], preference: FarePreference): PricedFareRoute[] {
  return [...routes].sort((a, b) => {
    const price = (a.totalKurus ?? Infinity) - (b.totalKurus ?? Infinity);
    const walking = a.walkingMeters - b.walkingMeters;
    const time = a.durationMinutes - b.durationMinutes;
    const transfers = Math.max(0, a.rides.length - 1) - Math.max(0, b.rides.length - 1);
    if (preference === 'cheapest') return price || time || walking || transfers;
    if (preference === 'comfortable') return transfers || walking || time || price || 0;
    return time || walking || transfers || price || 0;
  });
}
