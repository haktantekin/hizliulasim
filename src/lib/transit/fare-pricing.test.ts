import assert from 'node:assert/strict';
import test from 'node:test';
import { fareCards, type FareCard, type FareRide, type FareRoute } from './fare-contract.ts';
import { priceFareRoute, quoteFareRoute } from './fare-pricing.ts';
import { selectFareQuote } from './fare-quotes.ts';
import { getFareRouteHighlights, highlightFareRoutes, rankFareRoutes } from './fare-ranking.ts';
import { parseGoogleFareRoutes } from './fare-route-sources.ts';
import { extractTariffLinks, parseMinibusDistanceTariff, requireActiveTariff } from './official-fare-tables.ts';
import { minibusFarePostFields } from '../minibusFare.ts';

const ride = (overrides: Partial<FareRide> = {}): FareRide => ({
  vehicle: 'bus', line: '14F', board: 'Başlangıç', alight: 'Aktarma',
  stopCount: 7, boardingMinute: 720, ...overrides,
});
const route = (rides: FareRide[], properties: Partial<FareRoute> = {}): FareRoute => ({
  source: 'local', durationMinutes: 20, walkingMinutes: 5, walkingMeters: 360, rides, ...properties,
});
const noMinibuses = new Map();

test('discovers a changed official PDF link and rejects a document hosted elsewhere', () => {
  const site = 'https://tuhim.ibb.gov.tr/ucret-tarifeler/';
  const index = '<a href="/media/27550/yeni.pdf">İSTANBULKART (Elektronik Bilet) Ücret Tarifeleri</a>'
    + '<a href="https://third-party.invalid/media/1/minibus.pdf">Minibüs Ücret Tarifeleri</a>';
  assert.deepEqual(extractTariffLinks(index, site), {
    istanbulkart: 'https://tuhim.ibb.gov.tr/media/27550/yeni.pdf', minibus: undefined,
  });
});

test('uses a complete minibüs distance decision only once it takes effect in Istanbul', () => {
  const table = parseMinibusDistanceTariff([
    '15 Ocak 2027 Tarihinden İtibaren Geçerlidir', '0 - 4 KM 45,00', '4 - 7 KM 47,00',
    '7 - 11 KM 48,00', '11 - 15 KM 49,00', '15 - 20 KM 54,00',
  ], 'https://tuhim.ibb.gov.tr/media/27552/minibus.pdf', '2027-01-14T21:00:00Z');
  assert.equal(table.effectiveDate, '2027-01-15');
  assert.equal(table.bands[0][1], 4500);
  assert.throws(() => requireActiveTariff(table.effectiveDate, '2026-07-20', Date.parse('2027-01-14T20:59:59Z')));
  assert.doesNotThrow(() => requireActiveTariff(table.effectiveDate, '2026-07-20', Date.parse('2027-01-14T21:00:00Z')));
  assert.throws(() => parseMinibusDistanceTariff(['15.01.2027 Tarihinden İtibaren Geçerlidir', '0 - 4 KM 45,00'],
    table.sourceUrl, table.checkedAt));
});

test('posts only a listed minibüs code with the official form session fields', () => {
  const html = '<select id="UcretSelect"><option value="A31">A31</option></select>'
    + '<input value="state&amp;value" name="__VIEWSTATE"><input name="__EVENTVALIDATION" value="validation">';
  const body = minibusFarePostFields(html, 'a31');
  assert.equal(body?.get('UcretSelect'), 'A31');
  assert.equal(body?.get('__VIEWSTATE'), 'state&value');
  assert.equal(body?.get('__EVENTVALIDATION'), 'validation');
  assert.equal(minibusFarePostFields(html, 'A33'), null);
});

test('prices successive transfers in kuruş and restarts the 120-minute window', () => {
  const itinerary = route([
    ride(), ride({ board: 'İkinci', boardingMinute: 731, line: 'M2', vehicle: 'metro' }),
    ride({ board: 'Üçüncü', boardingMinute: 801 }),
    ride({ board: 'Dördüncü', boardingMinute: 841 }),
  ]);
  assert.deepEqual(priceFareRoute(itinerary, 'full', noMinibuses).fares.map((fare) => fare.amountKurus),
    [4620, 3440, 2642, 4620]);
  assert.equal(priceFareRoute(itinerary, 'student', noMinibuses).totalKurus, 6693);
});

test('uses Metrobüs stop bands, night pricing, and no incoming transfer', () => {
  const metrobus = ride({ vehicle: 'metrobus', line: '34Z', stopCount: 3, board: 'Metrobüs', boardingMinute: 780 });
  assert.equal(priceFareRoute(route([ride(), metrobus]), 'student', noMinibuses).totalKurus, 2255 + 1848);
  assert.equal(priceFareRoute(route([{ ...metrobus, boardingMinute: 160 }]), 'full', noMinibuses).totalKurus, 6859);
});

test('prices the 89M three-ride example and limits a journey to five discounted transfers', () => {
  const example = route([
    ride({ line: '89M', board: 'Marmara Sanayi Sitesi' }),
    ride({ line: 'MK31', board: 'İkitelli Köprüsü', boardingMinute: 732 }),
    ride({ line: '142E', board: 'Atatürk Mahallesi', boardingMinute: 750 }),
  ]);
  assert.equal(priceFareRoute(example, 'full', noMinibuses).totalKurus, 10702);
  assert.equal(priceFareRoute(example, 'student', noMinibuses).totalKurus, 4438);

  const sevenRides = route(Array.from({ length: 7 }, (_, index) =>
    ride({ board: `Durak ${index}`, boardingMinute: 720 + index * 10 })));
  assert.deepEqual(priceFareRoute(sevenRides, 'full', noMinibuses).fares.map(({ amountKurus }) => amountKurus),
    [4620, 3440, 2642, 1718, 1718, 1718, 4620]);

  const atBoundary = (minute: number) => route([ride(), ride({ board: 'Diğer', boardingMinute: minute })]);
  assert.equal(priceFareRoute(atBoundary(840), 'full', noMinibuses).fares[1].amountKurus, 3440);
  assert.equal(priceFareRoute(atBoundary(841), 'full', noMinibuses).fares[1].amountKurus, 4620);
});

test('uses boarding IDs for a same-point return after 30 minutes and keeps privileged early repeats unpriced', () => {
  const first = ride({ vehicle: 'metro', line: 'M2', board: 'İlk İstasyon', stopIds: ['metro:1', 'metro:2'] });
  const second = ride({ board: 'Başka Durak', boardingMinute: 730, stopIds: ['iett:1', 'iett:2'] });
  const last = ride({ vehicle: 'metro', line: 'M2', board: 'Farklı istasyon etiketi', stopIds: ['metro:1', 'metro:3'], boardingMinute: 751 });
  assert.deepEqual(priceFareRoute(route([first, second, last]), 'full', noMinibuses).fares.map(({ amountKurus }) => amountKurus),
    [4620, 3440, 4620]);
  const student = priceFareRoute(route([first, second, { ...last, boardingMinute: 749 }]), 'student', noMinibuses);
  assert.equal(student.fares[2].amountKurus, null);
  assert.equal(student.totalKurus, null);
});

test('uses the marine transfer ladder and preserves separate night and operator rules', () => {
  const departure = { vehicle: 'ferry', operator: 'Şehir Hatları', line: 'Üsküdar–Eminönü', board: 'Üsküdar', alight: 'Eminönü', boardingMinute: 740 } as const;
  const inbound = priceFareRoute(route([ride(), ride(departure)]), 'full', noMinibuses);
  assert.equal(inbound.fares[1].amountKurus, 2072);
  const outbound = priceFareRoute(route([ride(departure), ride({ board: 'Eminönü', boardingMinute: 765 })]), 'full', noMinibuses);
  assert.equal(outbound.fares[1].amountKurus, 1720);

  const harem = ride({ ...departure, operator: 'İDO', board: 'Harem', alight: 'Sirkeci' });
  assert.equal(priceFareRoute(route([ride(), harem]), 'full', noMinibuses).fares[1].amountKurus, 2072);
  assert.equal(priceFareRoute(route([ride({ boardingMinute: 10 }), ride({ ...departure, boardingMinute: 35 })]), 'full', noMinibuses).fares[1].amountKurus, 8286);
  assert.equal(priceFareRoute(route([ride({ ...departure, operator: 'Bilinmeyen' })]), 'full', noMinibuses).totalKurus, null);
});

test('prices a Turyol transfer between 78 and 16D without treating the special bus as an ordinary transfer', () => {
  const boat = ride({ vehicle: 'ferry', operator: 'Turyol', line: 'Kadıköy-Karaköy-Eminönü',
    board: 'Eminönü', alight: 'Kadıköy', boardingMinute: 765 });
  const trip = route([
    ride({ line: '78', operator: 'İETT', board: 'Kazım Karabekir Mahallesi', alight: 'Eminönü' }),
    boat, ride({ line: '16D', operator: 'İETT', board: 'Kadıköy', alight: 'Çatalçeşme', boardingMinute: 798 }),
  ], { source: 'google' });
  for (const [card, amounts] of [['full', [4620, 2072, 4620]], ['student', [2255, 602, 4620]]] as const) {
    const priced = priceFareRoute(trip, card, noMinibuses);
    assert.deepEqual(priced.fares.map(f => f.amountKurus), amounts);
    assert.equal(priced.totalKurus, amounts[0] + amounts[1] + amounts[2]);
  }
  const single = (changes: Partial<FareRide>) =>
    priceFareRoute(route([{ ...boat, ...changes }], { source: 'google' }), 'full', noMinibuses).totalKurus;
  assert.equal(single({ board: 'Kadıköy İskelesi', alight: 'Eminönü' }), 6521);
  assert.equal(single({ line: 'Boğaz Turu' }), null);
  assert.equal(single({ board: 'Harem', alight: 'Sirkeci' }), null);
  assert.equal(single({ board: 'Karaköy', alight: 'Eminönü' }), null);
});

test('uses exit time for Metrobüs refunds and preserves TCDD fare uncertainty', () => {
  const crossing = ride({ vehicle: 'metrobus', line: '34Z', stopCount: 1, boardingMinute: 55, alightingMinute: 65 });
  const night = priceFareRoute(route([crossing]), 'full', noMinibuses);
  assert.equal(night.totalKurus, 6859);
  assert.deepEqual(night.fares[0].metrobus, { chargedKurus: 6859, refundKurus: 0 });
  assert.equal(priceFareRoute(route([{ ...crossing, boardingMinute: 355, alightingMinute: 365 }]), 'full', noMinibuses).totalKurus, 3308);
  const late = priceFareRoute(route([{ ...crossing, boardingMinute: 720, alightingMinute: 841 }]), 'full', noMinibuses);
  assert.equal(late.totalKurus, 6859);
  assert.deepEqual(late.fares[0].metrobus, { chargedKurus: 6859, refundKurus: 0 });

  const train = ride({ vehicle: 'marmaray', line: 'B1', board: 'Halkalı', alight: 'Mustafa Kemal', stopCount: 1,
    boardingMinute: 720, alightingMinute: 961 });
  assert.equal(priceFareRoute(route([train]), 'full', noMinibuses).totalKurus, 8217);
  const m11 = ride({ vehicle: 'metro', line: 'M11', stopCount: 6, boardingMinute: 740, board: 'Gayrettepe' });
  assert.equal(priceFareRoute(route([m11]), 'full', noMinibuses).totalKurus, 4234);
  assert.equal(priceFareRoute(route([ride(), m11]), 'full', noMinibuses).totalKurus, null);
});

test('uses the card-specific Metrobüs turnstile charge and updates the total when the refund is disabled', () => {
  const bus = ride({ vehicle: 'metrobus', line: '34Z', board: 'Zincirlikuyu', alight: 'Söğütlüçeşme', stopCount: 7,
    boardingMinute: 720, alightingMinute: 750 });
  const example = route([bus]);
  const full = priceFareRoute(example, 'full', noMinibuses);
  assert.equal(full.totalKurus, 5281);
  assert.deepEqual(full.fares[0].metrobus, { chargedKurus: 6859, refundKurus: 1578 });
  const withoutRefund = priceFareRoute(example, 'full', noMinibuses, { metrobusRefund: false });
  assert.equal(withoutRefund.totalKurus, 6859);
  assert.deepEqual(withoutRefund.fares[0].metrobus, { chargedKurus: 6859, refundKurus: 0 });

  const student = priceFareRoute(example, 'student', noMinibuses);
  assert.equal(student.totalKurus, 2109);
  assert.deepEqual(student.fares[0].metrobus, { chargedKurus: 2255, refundKurus: 146 });

  const missingStops = priceFareRoute(route([{ ...bus, stopCount: 0 }]), 'full', noMinibuses);
  assert.equal(missingStops.totalKurus, null);
  assert.deepEqual(missingStops.fares[0].metrobus, { chargedKurus: 6859, refundKurus: null });

  const train = ride({ vehicle: 'marmaray', line: 'B1', board: 'Söğütlüçeşme', alight: 'Bostancı', stopCount: 5,
    boardingMinute: 760, alightingMinute: 775 });
  const mixed = route([bus, train]);
  assert.equal(priceFareRoute(mixed, 'full', noMinibuses).totalKurus, 9021);
  assert.equal(priceFareRoute(mixed, 'full', noMinibuses, { metrobusRefund: false }).totalKurus, 10599);
  assert.equal(priceFareRoute(mixed, 'full', noMinibuses, { marmarayRefund: false }).totalKurus, 11637);
});

test('selects the same fares as a fresh calculation for every card and refund choice', () => {
  const metrobus = ride({ vehicle: 'metrobus', line: '34Z', board: 'Zincirlikuyu', alight: 'Söğütlüçeşme', stopCount: 7 });
  const marmaray = ride({ vehicle: 'marmaray', line: 'B1', board: 'Söğütlüçeşme', alight: 'Bostancı', stopCount: 5, boardingMinute: 745 });
  const examples = [route([metrobus]), route([marmaray]), route([metrobus, marmaray]),
    route([{ ...metrobus, stopCount: 0 }, ride({ board: 'Farklı durak', boardingMinute: 740 })]), route([])];

  for (const example of examples) {
    const priced = priceFareRoute(example, 'full', noMinibuses);
    const fareQuotes = quoteFareRoute(example, noMinibuses);
    for (const card of Object.keys(fareCards) as FareCard[]) {
      for (const [marmarayRefund, metrobusRefund] of [[true, true], [false, true], [true, false], [false, false]]) {
        const expected = priceFareRoute(example, card, noMinibuses, { marmarayRefund, metrobusRefund });
        assert.deepEqual(selectFareQuote({ ...priced, fareQuotes }, card, marmarayRefund, metrobusRefund), { ...expected, fareQuotes });
      }
    }
  }

  const bus = priceFareRoute(route([metrobus]), 'full', noMinibuses);
  const withQuotes = { ...bus, fareQuotes: quoteFareRoute(bus, noMinibuses) };
  const alternative = { ...priceFareRoute(route([ride()]), 'full', noMinibuses), totalKurus: 6000 };
  assert.equal(rankFareRoutes([selectFareQuote(withQuotes, 'full', true, true), alternative], 'cheapest')[0].totalKurus, 5281);
  assert.equal(rankFareRoutes([selectFareQuote(withQuotes, 'full', true, false), alternative], 'cheapest')[0], alternative);
});

test('only quotes a free connection at a confirmed shared stop and preserves unknown special fares', () => {
  const first = ride({ line: '16D', stopIds: ['iett:100', 'iett:200'] });
  const second = ride({ line: '4', board: 'Ortak durak', stopIds: ['iett:200', 'iett:300'], boardingMinute: 735 });
  assert.equal(priceFareRoute(route([first, second]), 'full', noMinibuses).fares[1].amountKurus, 0);
  assert.equal(priceFareRoute(route([first, { ...second, stopIds: undefined }]), 'full', noMinibuses).totalKurus, null);
  assert.equal(priceFareRoute(route([ride({ line: 'MK31' }), ride({ vehicle: 'metro', line: 'M9', board: 'M9', boardingMinute: 735 })]), 'full', noMinibuses).totalKurus, null);
  for (const line of ['402', '403']) assert.equal(priceFareRoute(route([ride({ line })]), 'full', noMinibuses).totalKurus, null);
  assert.equal(priceFareRoute(route([ride({ line: '19V-1' })]), 'full', noMinibuses).totalKurus, 4620);
});

test('reads Google’s actual Marmaray line format and prices a nine-stop ride', () => {
  const [itinerary] = parseGoogleFareRoutes({ status: 'OK', routes: [{ legs: [{
    duration: { value: 1200 }, steps: [
      { travel_mode: 'WALKING', distance: { value: 200 }, duration: { value: 150 } },
      { travel_mode: 'TRANSIT', transit_details: {
        line: { short_name: 'B1 (Marmaray)', vehicle: { type: 'HEAVY_RAIL' } },
        departure_stop: { name: 'Yenikapı' }, arrival_stop: { name: 'Bostancı' },
        departure_time: { value: 1796808000 }, num_stops: 9,
      } },
    ],
  }] }] });
  assert.equal(itinerary.rides[0].vehicle, 'marmaray');
  assert.equal(itinerary.walkingMinutes, 3);
  const priced = priceFareRoute(itinerary, 'full', noMinibuses);
  assert.equal(priced.totalKurus, 4774);
  assert.deepEqual(priced.fares[0].marmaray, { chargedKurus: 7424, refundKurus: 2650 });
  const noRefund = priceFareRoute(itinerary, 'full', noMinibuses, { marmarayRefund: false });
  assert.equal(noRefund.totalKurus, 7424);
  assert.deepEqual(noRefund.fares[0].marmaray, { chargedKurus: 7424, refundKurus: 0 });

  const reverse = route([ride({ vehicle: 'marmaray', line: 'B1', board: 'Bostancı', alight: 'Yenikapı', stopCount: 9 })]);
  assert.deepEqual(priceFareRoute(reverse, 'student', noMinibuses).fares[0].marmaray, { chargedKurus: 2658, refundKurus: 426 });
  const sameStation = route([ride({ vehicle: 'marmaray', line: 'B1', board: 'Bostancı', alight: 'Bostancı', stopCount: 0 })]);
  assert.equal(priceFareRoute(sameStation, 'full', noMinibuses).totalKurus, 5511);
});

test('quotes the refund using a replacement tariff without changing route data', async () => {
  const { fallbackIstanbulkartTariff } = await import('../../data/transit/istanbul-fares.ts');
  const change = { ...fallbackIstanbulkartTariff, marmaray: [
    [7, [5000, 2000, 3000, 4500]], [43, [9000, 4000, 6000, 8100]],
  ] } as const;
  const itinerary = route([ride({ vehicle: 'marmaray', line: 'B1', board: 'Yenikapı', alight: 'Üsküdar', stopCount: 2 })]);
  const priced = priceFareRoute(itinerary, 'full', noMinibuses, { istanbulkart: change });
  assert.equal(priced.totalKurus, 5000);
  assert.deepEqual(priced.fares[0].marmaray, { chargedKurus: 9000, refundKurus: 4000 });
  assert.equal(priceFareRoute(itinerary, 'full', noMinibuses).totalKurus, 3740);
});

test('uses the official minibüs stop pair and leaves missing fare pairs unpriced', () => {
  const tariffs = new Map([['A31', {
    lineCode: 'A31', lineName: 'Bakırköy–İkitelli', flatFares: [], studentFareTry: 28,
    entries: [{ boarding: 'BAKIRKÖY', alighting: 'İKİTELLİ-ORGANİZE SAN.', fareTry: 52, distanceKm: 17.11 }],
  }]]);
  const minibus = ride({ vehicle: 'minibus', line: 'A31', board: 'İKİTELLİ-ORGANİZE SAN.', alight: 'BAKIRKÖY' });
  assert.equal(priceFareRoute(route([minibus]), 'student', tariffs).totalKurus, 5200);
  assert.equal(priceFareRoute(route([{ ...minibus, board: 'Bakırköy', alight: '4. Caddesi' }]), 'full', tariffs).totalKurus, 5200);
  assert.equal(priceFareRoute(route([ride(), { ...minibus, board: 'Başka Durak' }]), 'full', tariffs).totalKurus, null);
});

test('does not apply İstanbul fares to other cities with overlapping line codes', () => {
  const itinerary = route([ride({ operator: 'BURULAŞ', line: '3B' })], { source: 'google' });
  assert.equal(priceFareRoute(itinerary, 'full', noMinibuses).totalKurus, null);
});

test('marks a verified distance-band estimate independently from an exact stop-pair fare', () => {
  const tariff = {
    lineCode: 'A215', lineName: 'Sefaköy–İkitelli', flatFares: [],
    entries: [{ boarding: 'SEFAKÖY', alighting: 'MASKO', fareTry: 45, distanceKm: 6 }],
  };
  const minibus = ride({ vehicle: 'minibus', line: tariff.lineCode, board: 'Marmara Sanayi A Kapısı', alight: '4. Caddesi', distanceMeters: 3589 });
  const priced = priceFareRoute(route([minibus], { source: 'google' }), 'full', new Map([[tariff.lineCode, tariff]]));
  assert.equal(priced.totalKurus, 4300);
  assert.equal(priced.fares[0].estimated, true);
});

test('sorts by actual cost or by fewer transfers and less walking', () => {
  const cheapest = priceFareRoute(route([ride({ line: '3B' })], { durationMinutes: 34, walkingMeters: 480 }), 'full', noMinibuses);
  const comfortable = priceFareRoute(route([ride()], { walkingMeters: 100 }), 'full', noMinibuses);
  const unknown = priceFareRoute(route([ride({ line: '500T' })], { durationMinutes: 18 }), 'full', noMinibuses);
  const walking = priceFareRoute(route([], { durationMinutes: 50, walkingMeters: 3500 }), 'full', noMinibuses);
  const alternatives = [comfortable, walking, unknown, cheapest];
  assert.deepEqual(rankFareRoutes(alternatives, 'any'), alternatives);
  assert.deepEqual(rankFareRoutes(alternatives, 'cheapest'), [cheapest, comfortable, walking, unknown]);
  assert.deepEqual(rankFareRoutes([unknown, walking], 'cheapest'), [walking, unknown]);
  assert.deepEqual(rankFareRoutes(alternatives, 'comfortable'), [comfortable, unknown, cheapest, walking]);
  assert.deepEqual(rankFareRoutes(alternatives, 'fastest'), [unknown, comfortable, cheapest, walking]);
});

test('highlights the preferred routes without reordering or removing alternatives', () => {
  const comfortable = { ...route([ride()]), walkingMeters: 100, totalKurus: 6000, fares: [] };
  const cheapestTransit = { ...route([ride()]), durationMinutes: 25, totalKurus: 4500, fares: [] };
  const alternate = { ...route([ride()]), durationMinutes: 30, totalKurus: 7500, fares: [] };
  const fastest = { ...route([ride()]), durationMinutes: 12, walkingMeters: 450, totalKurus: null, fares: [] };
  const walking = { ...route([]), durationMinutes: 45, walkingMeters: 3500, totalKurus: 0, fares: [] };

  assert.deepEqual(highlightFareRoutes([comfortable, walking, alternate, fastest, cheapestTransit]), [
    { ...comfortable, highlights: ['comfortable'] }, walking, alternate,
    { ...fastest, highlights: ['fastest'] }, { ...cheapestTransit, highlights: ['cheapest'] },
  ]);
  assert.ok(highlightFareRoutes([walking, fastest]).every((route) => !route.highlights?.includes('cheapest')));
  const freeTransit = { ...cheapestTransit, totalKurus: 0 };
  assert.deepEqual(highlightFareRoutes([freeTransit]), [{ ...freeTransit, highlights: ['cheapest', 'fastest', 'comfortable'] }]);
  assert.deepEqual(rankFareRoutes([walking, freeTransit], 'cheapest'), [freeTransit, walking]);

  const [, previouslyUnlabelled] = highlightFareRoutes([walking, alternate, cheapestTransit, fastest, comfortable]);
  assert.equal(previouslyUnlabelled.highlights, undefined);
  assert.deepEqual(getFareRouteHighlights([previouslyUnlabelled]).get(previouslyUnlabelled), ['cheapest', 'fastest', 'comfortable']);
});
