import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { getSupportedMinibusCity, parseMinibusLinesPayload } from './minibusData.ts';
import { ankaraMinibusDetail, ankaraMinibusDistricts, ankaraMinibusLines } from './ankaraMinibus.ts';
import { minibusLineHeading } from './minibusDetailHeadings.ts';
import { izmirMinibusDistricts, izmirMinibusLines } from './izmirMinibus.ts';
import { getIzmirMinibusDetail } from './izmirMinibusDetails.ts';
import { buildSitemapGroups } from './sitemapEngine.ts';
import {
  buildMinibusCityLandingEntries,
  buildMinibusDistrictEntries,
  filterMinibusLinesForDistrict,
  findMinibusDistrict,
  istanbulMinibusPaths,
  mergeMinibusDistrictCatalogs,
  MinibusDirectoryError,
  parseMinibusDirectoryPayload,
  resolveMinibusDistrictLoad,
  resolveMinibusDirectoryRoute,
  resolveMinibusLineRequest,
} from './minibusDirectory.ts';

test('the İBB snapshot resolves the same numbered routes as the published WordPress links', async () => {
  const snapshot = JSON.parse(readFileSync(new URL('../data/minibus-lines.snapshot.json', import.meta.url), 'utf8'));
  const lines = parseMinibusLinesPayload(snapshot.payload);
  assert.equal(new Set(lines.map(l => l.slug)).size, lines.length);
  const districts = parseMinibusDirectoryPayload(JSON.parse(
    readFileSync(new URL('../data/minibus-districts.snapshot.json', import.meta.url), 'utf8')));
  const paths = istanbulMinibusPaths([...districts, ...ankaraMinibusDistricts], lines);
  assert.ok(paths.includes('istanbul/kadikoy'));
  assert.ok(!paths.includes('istanbul/adalar'));
  assert.equal(paths.length, new Set(paths).size);
  for (const slug of [
    'a30-4-guzergah-evren-mah-bagcilar-egt-ve-aras-hastanesi',
    'bl145-1-guzergah-adi-celaliye-guzelce-buyukcekmece-tuyap',
    'c88-pendik-harmandere',
    'c88-pendik-hilal-konutlari-kurtkoy-emsey-hospital',
    'c124-2-guzergah-icmeler-marmaray-aydinli-toplu-konutlari-bolgesi-birmes-sanayi-sitesi',
  ]) {
    const found = await resolveMinibusLineRequest('istanbul', slug, {
      detail: async () => null, directory: async () => { throw new Error('unavailable'); }, snapshot: () => lines,
    });
    assert.equal(found?.slug, slug);
    assert.equal(paths.includes('istanbul/' + slug), true);
  }
});

test('Ankara exposes 15 distinct lines via eight districts without mixing in Istanbul', () => {
  assert.equal(getSupportedMinibusCity('ankara')?.name, 'Ankara');
  const landing = buildMinibusCityLandingEntries(ankaraMinibusDistricts, 'ankara');
  assert.equal(landing.length, 8);
  const listed = new Set<string>();
  for (const { district, lineCount } of landing) {
    const lines = filterMinibusLinesForDistrict(ankaraMinibusLines, district);
    assert.ok(lineCount > 0);
    assert.equal(lineCount, lines.length);
    for (const line of lines) {
      listed.add(line.slug);
      assert.ok(ankaraMinibusDetail(line.slug)?.districts.some(d => d.slug === district.slug));
    }
  }
  assert.equal(listed.size, 15);
  assert.equal(ankaraMinibusLines.length, 15);
  const resolve = (slug: string) => resolveMinibusDirectoryRoute(ankaraMinibusDistricts, ankaraMinibusLines, 'ankara', slug);
  assert.equal(resolve('cankaya').kind, 'district');
  assert.equal(resolve('kadikoy').kind, 'not-found');
  assert.equal(resolve('c55-kadikoy-yenisahra-bati-atasehir').kind, 'not-found');
  for (const line of ankaraMinibusLines) {
    assert.equal(resolve(line.slug).kind, 'line');
    assert.equal(minibusLineHeading(line), line.name + ' Minibüs Hattı');
    const detail = ankaraMinibusDetail(line.slug);
    assert.ok(detail && detail.sections.length);
    for (const section of detail.sections) {
      assert.ok(section.length >= 2);
      assert.ok(section.every(({ lat, lng }) => lat > 39.7 && lat < 40.1 && lng > 32.5 && lng < 33));
    }
  }
  assert.ok((ankaraMinibusDetail('elvankent-sihhiye')?.sections.length ?? 0) > 1);
  assert.equal(ankaraMinibusDetail('olmayan'), null);
});

test('Izmir routes resolve by code and name under every named municipal district', () => {
  assert.equal(getSupportedMinibusCity('izmir')?.name, 'İzmir');
  const resolve = (slug: string) => resolveMinibusDirectoryRoute(izmirMinibusDistricts, izmirMinibusLines, 'izmir', slug);
  assert.equal(izmirMinibusLines.length, 392);
  assert.equal(new Set(izmirMinibusLines.map(l => l.code)).size, 392);
  assert.equal(izmirMinibusDistricts.length, 29);
  assert.ok(!izmirMinibusDistricts.some(d => d.name === 'Merkez'));
  const listed = new Set<string>();
  for (const { district, lineCount } of buildMinibusCityLandingEntries(izmirMinibusDistricts, 'izmir')) {
    assert.equal(resolve(district.slug).kind, 'district');
    const lines = filterMinibusLinesForDistrict(izmirMinibusLines, district);
    assert.equal(lines.length, lineCount);
    assert.ok(lineCount > 0);
    for (const line of lines) {
      assert.ok(getIzmirMinibusDetail(line.code)?.districts.some(d => d.slug === district.slug));
      listed.add(line.slug);
    }
  }
  assert.equal(listed.size, 392);
  for (const slug of listed) assert.equal(resolve(slug).kind, 'line');
  for (const slug of ['kadikoy', 'elvankent-sihhiye', 'karşılığı-yok']) assert.equal(resolve(slug).kind, 'not-found');
  const group = buildSitemapGroups({
    baseUrl: 'https://hizliulasim.com', categories: [], staticPaths: [], busCodes: [], cmsItems: [],
  }).find(g => g.name === 'minibus-hatlari');
  const entries = new Set(group?.entries.map(e => new URL(e.url).pathname));
  for (const item of [...izmirMinibusLines, ...izmirMinibusDistricts]) {
    assert.ok(entries.has('/minibus-hatlari/izmir/' + item.slug));
  }
});

test('Izmir stores distinct variants, handles mismatched direction fields and leaves missing data empty', () => {
  const details = izmirMinibusLines.map(l => getIzmirMinibusDetail(l.code));
  assert.equal(details.filter(d => d?.routes.length).length, 391);
  assert.equal(details.filter(d => d?.fares.length).length, 351);
  for (const d of details) {
    assert.ok(d && (d.fares.length || d.routes.length));
    assert.ok(d.fares.every(f => f.label && f.amount > 0));
    assert.ok(d.routes.every(r => r.title && d.shapes[r.shape]));
    for (const shape of d.shapes) {
      const points: number[][] = JSON.parse(shape);
      assert.ok(points.length >= 2 && points.every(([lat, lng]) => lat > 37 && lat < 40 && lng > 25 && lng < 29.5));
    }
  }
  assert.equal(getIzmirMinibusDetail('M01')?.routes.length, 6);
  assert.equal(getIzmirMinibusDetail('M01')?.routes[0].title, 'KARŞIYAKA - EGEKENT');
  assert.deepEqual(getIzmirMinibusDetail('BUCA1')?.routes.map(r => r.direction), ['Gidiş', 'Dönüş']);
  assert.equal(getIzmirMinibusDetail('ALĞ02')?.shapes.length, 1);
  assert.equal(getIzmirMinibusDetail('ALĞ02')?.routes.length, 2);
  assert.equal(getIzmirMinibusDetail('DKL003')?.routes.length, 0);
  assert.equal(getIzmirMinibusDetail('BAY04')?.fares.length, 0);
  assert.equal(getIzmirMinibusDetail('toString'), null);
});

const validPayload = {
  version: 1,
  generatedAt: '2026-10-28T12:00:00Z',
  cities: [
    {
      id: 78,
      name: 'İstanbul',
      slug: 'istanbul',
      districts: [
        {
          id: 79,
          name: 'Kadıköy',
          slug: 'kadikoy',
          sourceIds: [
            '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
            '{187F9301-AC1B-4F24-BEEE-080711CF6C70}',
          ],
          lineIds: [101, 102],
        },
      ],
    },
  ],
};

const districtSnapshotPayload = JSON.parse(
  readFileSync(new URL('../data/minibus-districts.snapshot.json', import.meta.url), 'utf8'),
) as unknown;

test('parses the WordPress category catalog into explicit city and district relations', () => {
  const districts = parseMinibusDirectoryPayload(validPayload);

  assert.deepEqual(districts, [
    {
      id: 79,
      name: 'Kadıköy',
      slug: 'kadikoy',
      cityId: 78,
      cityName: 'İstanbul',
      citySlug: 'istanbul',
      sourceIds: [
        '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
        '{187F9301-AC1B-4F24-BEEE-080711CF6C70}',
      ],
      lineIds: [101, 102],
    },
  ]);
  assert.equal(findMinibusDistrict(districts, 'İSTANBUL', 'KADIKÖY')?.id, 79);
});

test('parses and matches a WordPress line category by official source identity', async () => {
  const directoryModule = await import('./minibusDirectory.ts') as unknown as Record<string, unknown>;
  assert.equal(typeof directoryModule.parseMinibusEditorialLinesPayload, 'function');
  assert.equal(typeof directoryModule.findMinibusEditorialLine, 'function');

  const parseEditorialLines = directoryModule.parseMinibusEditorialLinesPayload as (payload: unknown) => Array<Record<string, unknown>>;
  const findEditorialLine = directoryModule.findMinibusEditorialLine as (
    lines: Array<Record<string, unknown>>,
    citySlug: string,
    line: ReturnType<typeof parseMinibusLinesPayload>[number],
  ) => Record<string, unknown> | null;
  const editorialLines = parseEditorialLines({
    ...validPayload,
    cities: [{
      ...validPayload.cities[0],
      lines: [{
        id: 101,
        categoryId: 501,
        code: 'A19',
        name: 'Bakırköy-Hastane-Esenler-Atışalanı',
        slug: 'a19-bakirkoy-hastane-esenler-atisalani',
        sourceIds: ['{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}'],
        vehicleType: 'minibus',
        infoHtml: '<p>Hat hakkında editoryal bilgi.</p>',
        data: {
          sourceId: '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
          details: {
            routeName: 'Bakırköy-Hastane-Esenler-Atışalanı',
            lengthKm: 18.4,
            durationMinutes: 55,
            weekday: { start: '06:00', end: '23:30', intervalMinutes: 10 },
          },
          outboundRoute: [{ lat: 40.98, lng: 28.87 }],
          returnRoute: [{ lat: 41.04, lng: 28.88 }],
          schedule: {
            weekdayOutbound: ['06:00'],
            weekdayReturn: ['06:15'],
            weekendOutbound: [],
            weekendReturn: [],
          },
          stops: [{ id: 1, name: 'Bakırköy' }],
          stopsVerified: true,
          syncedAt: '2026-10-28T12:00:00Z',
          errors: [],
        },
      }],
    }],
  });
  const cachedData = editorialLines[0].data as {
    details: { routeName: string };
    stops: Array<{ id: number; name: string }>;
  } | undefined;
  const [officialLine] = parseMinibusLinesPayload({
    d: JSON.stringify([{
      Value: '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
      Text: 'A19 - Bakırköy-Hastane-Esenler-Atışalanı',
      Status: 'MİNİBÜS',
    }]),
  });

  assert.equal(editorialLines[0].infoHtml, '<p>Hat hakkında editoryal bilgi.</p>');
  assert.equal(editorialLines[0].vehicleType, 'minibus');
  assert.equal(cachedData?.details.routeName, 'Bakırköy-Hastane-Esenler-Atışalanı');
  assert.deepEqual(cachedData?.stops, [{ id: 1, name: 'Bakırköy' }]);
  assert.equal(findEditorialLine(editorialLines, 'istanbul', officialLine)?.id, 101);
});

test('maps the WordPress line directory to the public catalog with cached detail data', async () => {
  const directoryModule = await import('./minibusDirectory.ts') as unknown as Record<string, unknown>;
  assert.equal(typeof directoryModule.toMinibusLineCatalog, 'function');
  const parseEditorialLines = directoryModule.parseMinibusEditorialLinesPayload as (payload: unknown) => Array<Record<string, unknown>>;
  const toCatalog = directoryModule.toMinibusLineCatalog as (lines: Array<Record<string, unknown>>) => Array<Record<string, unknown>>;
  const editorialLines = parseEditorialLines({
    ...validPayload,
    cities: [{
      ...validPayload.cities[0],
      lines: [{
        id: 101,
        categoryId: 501,
        code: 'A19',
        name: 'Bakırköy-Hastane-Esenler-Atışalanı',
        slug: 'a19-bakirkoy-hastane-esenler-atisalani',
        sourceIds: ['{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}'],
        vehicleType: 'minibus',
        infoHtml: '<p>Bilgi.</p>',
        data: {
          sourceId: '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
          details: { routeName: 'A19 Güzergâhı' },
          outboundRoute: [],
          returnRoute: [],
          schedule: {
            weekdayOutbound: [], weekdayReturn: [], weekendOutbound: [], weekendReturn: [],
          },
          stops: [],
          stopsVerified: false,
          errors: [],
        },
      }],
    }],
  });

  assert.deepEqual(toCatalog(editorialLines), [{
    code: 'A19',
    name: 'Bakırköy-Hastane-Esenler-Atışalanı',
    slug: 'a19-bakirkoy-hastane-esenler-atisalani',
    vehicleType: 'minibus',
    vehicleTypeLabel: 'Minibüs',
    sourceIds: ['{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}'],
    infoHtml: '<p>Bilgi.</p>',
    cachedData: editorialLines[0].data,
  }]);
});

test('parses one cached line from the lightweight WordPress detail endpoint', async () => {
  const directoryModule = await import('./minibusDirectory.ts') as unknown as Record<string, unknown>;
  assert.equal(typeof directoryModule.parseMinibusCachedLinePayload, 'function');
  const parseCachedLine = directoryModule.parseMinibusCachedLinePayload as (payload: unknown) => {
    slug: string;
    data: { details: { routeName: string } } | null;
  };
  const line = parseCachedLine({
    version: 1,
    city: { id: 78, name: 'İstanbul', slug: 'istanbul' },
    line: {
      id: 101,
      categoryId: 501,
      code: 'A19',
      name: 'Bakırköy-Hastane-Esenler-Atışalanı',
      slug: 'a19-bakirkoy-hastane-esenler-atisalani',
      sourceIds: ['{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}'],
      vehicleType: 'minibus',
      infoHtml: '<p>Bilgi.</p>',
      data: {
        sourceId: '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
        details: { routeName: 'A19 Güzergâhı' },
        outboundRoute: [],
        returnRoute: [],
        schedule: {
          weekdayOutbound: [], weekdayReturn: [], weekendOutbound: [], weekendReturn: [],
        },
        stops: [],
        stopsVerified: true,
        errors: [],
      },
    },
  });

  assert.equal(line.slug, 'a19-bakirkoy-hastane-esenler-atisalani');
  assert.equal(line.data?.details.routeName, 'A19 Güzergâhı');
});

test('rejects malformed cached WordPress route data instead of rendering untrusted coordinates', async () => {
  const directoryModule = await import('./minibusDirectory.ts');
  assert.throws(
    () => directoryModule.parseMinibusEditorialLinesPayload({
      ...validPayload,
      cities: [{
        ...validPayload.cities[0],
        lines: [{
          id: 101,
          categoryId: 501,
          code: 'A19',
          name: 'Bakırköy-Hastane-Esenler-Atışalanı',
          slug: 'a19-bakirkoy-hastane-esenler-atisalani',
          sourceIds: ['{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}'],
          vehicleType: 'minibus',
          infoHtml: '',
          data: {
            sourceId: '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
            details: { routeName: 'A19 Güzergâhı' },
            outboundRoute: [{ lat: 999, lng: 28.87 }],
            returnRoute: [],
            schedule: {
              weekdayOutbound: [], weekdayReturn: [], weekendOutbound: [], weekendReturn: [],
            },
            stops: [],
            stopsVerified: false,
            errors: [],
          },
        }],
      }],
    }),
    (error) => error instanceof MinibusDirectoryError && /koordinat/i.test(error.message),
  );
});

test('treats empty category markup as no information tab content', async () => {
  const directoryModule = await import('./minibusDirectory.ts') as unknown as Record<string, unknown>;
  assert.equal(typeof directoryModule.hasMeaningfulMinibusInfo, 'function');
  const hasMeaningfulInfo = directoryModule.hasMeaningfulMinibusInfo as (html: string | null | undefined) => boolean;

  assert.equal(hasMeaningfulInfo('<p> &nbsp; </p>'), false);
  assert.equal(hasMeaningfulInfo('<p>Hat hakkında bilgi.</p>'), true);
});

test('reads minibüs information from the matching standard WordPress category response', async () => {
  const directoryModule = await import('./minibusDirectory.ts') as unknown as Record<string, unknown>;
  assert.equal(typeof directoryModule.parseMinibusCategoryInfoPayload, 'function');
  const parseCategoryInfo = directoryModule.parseMinibusCategoryInfoPayload as (
    payload: unknown,
    slug: string,
  ) => string;

  assert.equal(
    parseCategoryInfo([
      {
        id: 146,
        name: 'A19 Bakırköy-Hastane-Esenler-Atışalanı',
        slug: 'a19-bakirkoy-hastane-esenler-atisalani',
        parent: 78,
        description: '<p>A19 hattı hakkında bilgi.</p>',
      },
    ], 'a19-bakirkoy-hastane-esenler-atisalani'),
    '<p>A19 hattı hakkında bilgi.</p>',
  );
  assert.equal(
    parseCategoryInfo([
      {
        id: 147,
        slug: 'baska-hat',
        description: '<p>Başka hat bilgisi.</p>',
      },
    ], 'a19-bakirkoy-hastane-esenler-atisalani'),
    '',
  );
});

test('filters official lines only by source identity, never by words in the route name', () => {
  const districts = parseMinibusDirectoryPayload(validPayload);
  const kadikoy = findMinibusDistrict(districts, 'istanbul', 'kadikoy');
  assert.ok(kadikoy);

  const lines = parseMinibusLinesPayload({
    d: JSON.stringify([
      {
        Value: '{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}',
        Text: 'C55 - Kadıköy-Yenisahra-Batı Ataşehir',
        Status: 'MİNİBÜS',
      },
      {
        Value: '{187F9301-AC1B-4F24-BEEE-080711CF6C70}',
        Text: 'C50 - Adında ilçe geçmeyen doğrulanmış hat',
        Status: 'MİNİBÜS',
      },
      {
        Value: '{AB5CECBB-4E3D-4EAD-97B8-E34AF2DEB8AA}',
        Text: 'BL322 - Selimpaşa-Ortaköy-Kadıköy',
        Status: 'MİNİBÜS',
      },
    ]),
  });

  assert.deepEqual(
    filterMinibusLinesForDistrict(lines, kadikoy).map((line) => line.code),
    ['C50', 'C55'],
  );
});

test('rejects malformed CMS data instead of publishing a partial district catalog', () => {
  assert.throws(
    () => parseMinibusDirectoryPayload({
      ...validPayload,
      cities: [
        {
          ...validPayload.cities[0],
          districts: [
            {
              ...validPayload.cities[0].districts[0],
              sourceIds: ['not-a-source-id'],
            },
          ],
        },
      ],
    }),
    (error) => error instanceof MinibusDirectoryError && /kaynak kimliği/i.test(error.message),
  );
});

test('rejects duplicate district slugs inside the same city to keep route resolution deterministic', () => {
  assert.throws(
    () => parseMinibusDirectoryPayload({
      ...validPayload,
      cities: [
        {
          ...validPayload.cities[0],
          districts: [
            validPayload.cities[0].districts[0],
            { ...validPayload.cities[0].districts[0], id: 999 },
          ],
        },
      ],
    }),
    (error) => error instanceof MinibusDirectoryError && /yinelenen ilçe slug/i.test(error.message),
  );
});

test('rejects non-administrative child categories such as Metro from the Istanbul directory', () => {
  assert.throws(
    () => parseMinibusDirectoryPayload({
      ...validPayload,
      cities: [{
        ...validPayload.cities[0],
        districts: [{
          id: 999,
          name: 'Metro',
          slug: 'metro',
          sourceIds: [],
          lineIds: [],
        }],
      }],
    }),
    (error) => error instanceof MinibusDirectoryError && /idari ilçe/i.test(error.message),
  );
});

test('resolves an explicit district before a line at the same URL level', () => {
  const districts = parseMinibusDirectoryPayload(validPayload);
  const lines = parseMinibusLinesPayload({
    d: JSON.stringify([
      {
        Value: '{99999999-9999-9999-9999-999999999999}',
        Text: 'KADIKOY - Slug çakışması örneği',
        Status: 'MİNİBÜS',
      },
    ]),
  });
  const collidingLine = { ...lines[0], slug: 'kadikoy' };

  assert.equal(
    resolveMinibusDirectoryRoute(districts, [collidingLine], 'istanbul', 'kadikoy').kind,
    'district',
  );
  assert.equal(
    resolveMinibusDirectoryRoute(districts, [collidingLine], 'istanbul', 'olmayan').kind,
    'not-found',
  );
});

test('keeps a catalog rejection distinct from a legitimate empty district catalog', () => {
  const failure = new MinibusDirectoryError('snapshot da geçersiz');
  const rejected = resolveMinibusDistrictLoad({ status: 'rejected', reason: failure });
  const empty = resolveMinibusDistrictLoad({ status: 'fulfilled', value: [] });

  assert.equal(rejected.status, 'error');
  assert.equal(rejected.error, failure);
  assert.deepEqual(empty, { status: 'ready', districts: [] });
});

test('accepts a real district with no lines so all Istanbul districts remain linkable', () => {
  const districts = parseMinibusDirectoryPayload({
    ...validPayload,
    cities: [{
      ...validPayload.cities[0],
      districts: [{
        id: 80,
        name: 'Adalar',
        slug: 'adalar',
        sourceIds: [],
        lineIds: [],
      }],
    }],
  });

  assert.deepEqual(districts[0].sourceIds, []);
  assert.equal(districts[0].slug, 'adalar');
});

test('overlays CMS relations per district without hiding districts missing from a partial CMS catalog', () => {
  const snapshot = parseMinibusDirectoryPayload({
    ...validPayload,
    cities: [{
      ...validPayload.cities[0],
      districts: [
        validPayload.cities[0].districts[0],
        {
          id: 80,
          name: 'Üsküdar',
          slug: 'uskudar',
          sourceIds: ['{AAAAAAAA-0000-0000-0000-000000000000}'],
          lineIds: [],
        },
      ],
    }],
  });
  const cms = parseMinibusDirectoryPayload({
    ...validPayload,
    cities: [{
      ...validPayload.cities[0],
      districts: [{
        ...validPayload.cities[0].districts[0],
        sourceIds: ['{BBBBBBBB-0000-0000-0000-000000000000}'],
      }],
    }],
  });

  const merged = mergeMinibusDistrictCatalogs(snapshot, cms);
  assert.deepEqual(merged.map((district) => district.slug), ['kadikoy', 'uskudar']);
  assert.deepEqual(merged[0].sourceIds, ['{BBBBBBBB-0000-0000-0000-000000000000}']);
  assert.deepEqual(merged[1].sourceIds, ['{AAAAAAAA-0000-0000-0000-000000000000}']);
});

test('does not let newly created empty CMS categories erase verified snapshot relations', () => {
  const snapshot = parseMinibusDirectoryPayload(validPayload);
  const cms = parseMinibusDirectoryPayload({
    ...validPayload,
    cities: [{
      ...validPayload.cities[0],
      districts: [{
        ...validPayload.cities[0].districts[0],
        sourceIds: [],
        lineIds: [],
      }],
    }],
  });

  const merged = mergeMinibusDistrictCatalogs(snapshot, cms);
  assert.deepEqual(merged[0].sourceIds, snapshot[0].sourceIds);
  assert.deepEqual(merged[0].lineIds, snapshot[0].lineIds);
});

test('keeps all verified relations when WordPress exposes all 39 newly created empty categories', () => {
  const snapshot = parseMinibusDirectoryPayload(districtSnapshotPayload);
  const emptyCms = snapshot.map((district) => ({ ...district, sourceIds: [], lineIds: [] }));

  const merged = mergeMinibusDistrictCatalogs(snapshot, emptyCms);
  assert.equal(merged.length, 39);
  assert.equal(
    merged.reduce((total, district) => total + district.sourceIds.length, 0),
    snapshot.reduce((total, district) => total + district.sourceIds.length, 0),
  );
});

test('keeps zero-line districts in the city directory with an explicit zero count', () => {
  const districts = parseMinibusDirectoryPayload({
    ...validPayload,
    cities: [{
      ...validPayload.cities[0],
      districts: [{
        id: 80,
        name: 'Adalar',
        slug: 'adalar',
        sourceIds: [],
        lineIds: [],
      }],
    }],
  });

  assert.deepEqual(buildMinibusDistrictEntries([], districts), [{
    district: districts[0],
    lineCount: 0,
  }]);
});

test('keeps district links with an unknown count when the official line source is unavailable', () => {
  const districts = parseMinibusDirectoryPayload(validPayload);

  assert.deepEqual(buildMinibusDistrictEntries(null, districts), [{
    district: districts[0],
    lineCount: null,
  }]);
});

test('builds the city landing directory without loading the full line catalog', () => {
  const districts = parseMinibusDirectoryPayload(validPayload);

  assert.deepEqual(buildMinibusCityLandingEntries(districts, 'istanbul'), [{
    district: districts[0],
    lineCount: 2,
  }]);
  assert.deepEqual(buildMinibusCityLandingEntries(districts, 'ankara'), []);
});

test('reads a line detail freshly from WordPress after an admin data sync', () => {
  const serviceSource = readFileSync(new URL('../services/minibus.ts', import.meta.url), 'utf8');
  const detailFetcher = serviceSource.match(
    /export async function fetchMinibusCachedLine[\s\S]*?\r?\n}\r?\n/,
  )?.[0] ?? '';

  assert.match(detailFetcher, /cache:\s*'no-store'/);
  assert.doesNotMatch(detailFetcher, /next:\s*{\s*revalidate:/);
});

test('prefers one fresh detail request, and requires a confirmed missing route before a 404', async () => {
  const entry = {
    id: 5, categoryId: 5, code: 'A08', name: 'Sefaköy', slug: 'a08-sefakoy',
    cityId: 78, citySlug: 'istanbul', cityName: 'İstanbul', vehicleType: 'minibus' as const,
    sourceIds: ['{FC8193A4-E0A1-4091-9146-F0C8EEE2A0A4}'], infoHtml: '', data: null,
  };
  let directoryCalls = 0;
  const readers = {
    detail: async () => entry,
    directory: async () => { directoryCalls++; return [entry]; },
    snapshot: () => [],
  };
  const found = await resolveMinibusLineRequest('istanbul', entry.slug, readers);
  assert.equal(found?.name, entry.name);
  assert.equal(directoryCalls, 0);
  assert.equal(await resolveMinibusLineRequest('istanbul', 'different', readers), null);
  assert.equal(directoryCalls, 1);
  const failed = { ...readers, detail: async () => null, directory: async () => { throw new Error('unavailable'); } };
  await assert.rejects(resolveMinibusLineRequest('istanbul', 'unknown', failed), /unavailable/);
  await assert.rejects(resolveMinibusLineRequest('istanbul', 'unknown', { ...failed, directory: async () => [] }), /boş/);
  assert.ok(found);
  assert.equal(await resolveMinibusLineRequest('istanbul', entry.slug, { ...failed, snapshot: () => [found] }), found);
  assert.equal(await resolveMinibusLineRequest('istanbul', entry.slug, {
    ...failed, directory: async () => [{ ...entry, slug: 'another' }], snapshot: () => [found],
  }), null);
});
