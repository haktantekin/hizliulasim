import type { OperatorDirection } from '@/lib/regional';

async function read(url: string, init?: RequestInit) {
  const r = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(9500),
    cache: 'no-store',
  });
  if (!r.ok) throw Error('Operator unavailable');
  return r.text();
}
const time = /^(?:[012]\d):[0-5]\d$/;
function valid([lng, lat]: number[]) {
  return lng > 25 && lng < 46 && lat > 35 && lat < 43;
}
function mercator([x, y]: number[]) {
  return [((x / 6378137) * 180) / Math.PI, (Math.atan(Math.sinh(y / 6378137)) * 180) / Math.PI].map((n) =>
    Number(n.toFixed(6)),
  );
}
type Feature = {
  geometry: { coordinates: number[] | number[][] };
  properties: {
    id: number;
    ad: string;
    yon: string;
    sira: number;
    durak_kod: number;
    hat_guzergah_id: number;
  };
};
function schedule(page: string) {
  const result: Record<string, string[][]> = {};
  for (const section of page.matchAll(/<section[^>]*data-yon="(\d+)"[^>]*>([\s\S]*?)<\/section>/g)) {
    const week: string[][] = [[], [], []];
    for (const row of section[2].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = Array.from(row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g));
      if (cells.length === 3)
        cells.forEach((cell, i) => {
          const t = cell[1].trim();
          if (time.test(t)) week[i].push(t);
        });
    }
    result[section[1]] = week;
  }
  return result;
}
export async function trabzon(id: string): Promise<OperatorDirection[]> {
  const base = 'https://ulasim.trabzon.bel.tr/Web/';
  const get = (k: string) => read(base + k + '?hatIdler=' + id);
  const [lines, stops, hours] = await Promise.all([
    get('GetHatGeoJson'),
    get('GetHatDurakGeoJson'),
    get('HatSaat').catch(() => ''),
  ]);
  const routes: Feature[] = JSON.parse(lines).features;
  const locations: Feature[] = JSON.parse(stops).features;
  const times = schedule(hours);
  return routes.map(({ properties: p, geometry }) => {
    const points = locations
      .filter((s) => s.properties.hat_guzergah_id === p.id)
      .sort((a, b) => a.properties.sira - b.properties.sira)
      .flatMap((s) => {
        const [lng, lat] = mercator(s.geometry.coordinates as number[]);
        return valid([lng, lat])
          ? [{ name: s.properties.ad, lat, lng, detail: String(s.properties.durak_kod ?? '') }]
          : [];
      });
    return {
      label: p.ad,
      points,
      path: (geometry.coordinates as number[][]).map(mercator).filter(valid),
      week: routes.filter((r) => r.properties.yon === p.yon).length === 1 ? (times[p.yon] ?? []) : [],
    };
  });
}

type TekShape = { stops: { name: string; lat: number; lng: number }[]; path: number[][] };
export async function tekirdag(id: string): Promise<OperatorDirection[]> {
  const base = 'https://www.tekulas.com.tr/';
  const form = new FormData();
  form.set('action', 'tekulas_guzergah_data');
  form.set('line_no', id);
  form.set('line_name', '');
  const [raw, page] = await Promise.all([
    read(base + 'wp-admin/admin-ajax.php', { method: 'POST', body: form }).catch(() => ''),
    read(base + 'ulasim/' + id + '/').catch(() => ''),
  ]);
  const data = raw.startsWith('{') ? JSON.parse(raw).data : null;
  const table = page.match(/<script id="tekulas-data"[^>]*>([^<]+)<\/script>/);
  const times = table ? JSON.parse(table[1]) : {};
  return ['gidis', 'donus'].map((key, i) => {
    const shape: TekShape | undefined = data?.[key];
    const week = [8, 6, 7].map((day) =>
      Object.values<string[]>(times[i ? 'D' : 'G']?.[day] ?? {})
        .flat()
        .filter((t) => time.test(t))
        .sort(),
    );
    const path = (shape?.path ?? []).map(([lat, lng]) => [lng, lat]).filter(valid);
    const points = (shape?.stops ?? [])
      .filter((p) => valid([p.lng, p.lat]))
      .map(({ name, lat, lng }) => ({ name, lat, lng }));
    return { label: data?.[key + 'Label'] || (i ? 'Dönüş' : 'Gidiş'), week, path, points };
  });
}
export async function kayseri(code: string) {
  const base = 'https://www.kayseriulasim.com/';
  const rows: { HAT_ID: string; HAT_ADI: string; HAT_TURU: string }[] = JSON.parse(
    await read(base + 'OtobusTramvayHatlari/HatArama/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ Search: code }),
    }),
  );
  return rows
    .filter((r) => r.HAT_ID && r.HAT_ADI)
    .slice(0, 60)
    .map((r) => ({
      id: String(r.HAT_ID),
      name: r.HAT_ID + ' · ' + r.HAT_ADI,
      detail: 'Duraklar ve hareket saatleri',
      url:
        base +
        'OtobusTramvayHatlariHatDetay/HatDetay/' +
        encodeURIComponent(r.HAT_ID) +
        '/?HAT_TURU=' +
        encodeURIComponent(r.HAT_TURU) +
        '&&HAT_YON=DEPARTURE',
    }));
}

export async function mersin(code: string, sides: ('G' | 'D')[]): Promise<OperatorDirection[]> {
  type Row = Record<string, { 0?: string }>;
  const load = async (type: string, side: string): Promise<Row[]> => {
    const body = new URLSearchParams({
      [type === 'tarifeler' ? 'hat_no' : 'hatno']: code + '-' + side,
      tipi: type,
    });
    const data = JSON.parse(
      await read('https://ulasim.mersin.bel.tr/ajax/bilgi.php', { method: 'POST', body }),
    );
    return Array.isArray(data) ? data : [];
  };
  const directions = await Promise.all(
    sides.map(async (side) => {
      const [events, stops, geometry] = await Promise.all(
        ['tarifeler', 'hatdurak', 'hatguzergah'].map((t) => load(t, side).catch(() => [])),
      );
      const week: string[][] = [[], [], []];
      for (const row of events) {
        const day = ['Haftaiçi', 'Cumartesi', 'Pazar'].indexOf(row.tarife_gun?.[0] ?? '');
        const value = row.saat?.[0]?.trim();
        if (day < 0 || !value || !time.test(value)) continue;
        const status = row.durum?.[0] === '1' ? row.baslik?.[0] || 'Değişiklik' : '';
        const note = [
          status === 'Gec' ? 'Gecikmeli' : status,
          row.aciklama?.[0],
          row.tarife_turu?.[0] === 'T' ? 'Takviye' : '',
          row.tarife_not?.[0],
        ]
          .filter(Boolean)
          .join(', ');
        week[day].push(value + (note ? ' (' + note + ')' : ''));
      }
      const points = stops
        .map((s) => ({
          name: s.durak_adi?.[0] || '',
          lat: Number(s.enlem?.[0]),
          lng: Number(s.boylam?.[0]),
          detail: s.durak_no?.[0] || '',
        }))
        .filter((p) => p.name && valid([p.lng, p.lat]));
      const path = geometry.map((s) => [Number(s.boylam?.[0]), Number(s.enlem?.[0])]).filter(valid);
      return { label: side === 'G' ? 'Gidiş' : 'Dönüş', points, path, week };
    }),
  );
  return directions.filter((d) => d.points.length || d.week.flat().length);
}

export async function manisa(code: string): Promise<OperatorDirection[]> {
  const d = JSON.parse(await read('https://manulas.com.tr/api/public/routes/' + encodeURIComponent(code)));
  if (d.no !== code) throw Error('Line not found');
  const points = d.stops
    .filter((p: { lat: number; lng: number }) => valid([p.lng, p.lat]))
    .map((p: { name: string; lat: number; lng: number; id: string }) => ({
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      detail: p.id,
    }));
  const path = (d.coords ?? []).map(([lat, lng]: number[]) => [lng, lat]).filter(valid);
  const week = ['weekday', 'saturday', 'sunday'].map((k) =>
    (d.times?.[k] ?? []).filter((t: string) => time.test(t)),
  );
  return [{ label: d.name, points, path, week }];
}

export async function kayseriLine(code: string): Promise<OperatorDirection[]> {
  const base = 'https://www.kayseriulasim.com/';
  const match = (await kayseri(code)).find((r) => r.id === code);
  if (!match) return [];
  const directions = await Promise.all(
    ['DEPARTURE', 'ARRIVAL'].map(async (dir, i) => {
      const [html, geo] = await Promise.all([
        read(match.url.replace('HAT_YON=DEPARTURE', 'HAT_YON=' + dir)).catch(() => ''),
        read(
          base +
            'OtobusTramvayHatlari/OtobusDuraklariHaritaJSON?lineId=' +
            encodeURIComponent(code) +
            '&&directions=' +
            (i + 1),
        ).catch(() => '[]'),
      ]);
      const week: string[][] = [[], [], []];
      for (const table of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
        if (!table[1].includes('Cumartesi') || !table[1].includes('Pazar')) continue;
        for (const tr of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
          const cells = Array.from(tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi));
          if (cells.length === 3)
            cells.forEach((cell, d) => {
              const value = cell[1].replace(/<[^>]*>/g, '').trim();
              if (time.test(value)) week[d].push(value);
            });
        }
      }
      let points: OperatorDirection['points'] = [];
      try {
        const rows: { Lat: string; Lng: string; DurakAdi: string; DurakNo: string }[] = JSON.parse(geo);
        points = rows
          .filter((p) => valid([+p.Lng, +p.Lat]))
          .map((p) => ({ lat: +p.Lat, lng: +p.Lng, name: p.DurakAdi, detail: p.DurakNo }));
      } catch {
        /* The operator's map may be offline while its timetable is available. */
      }
      return { label: i ? 'Dönüş' : 'Gidiş', week, points, path: [] };
    }),
  );
  return directions.filter((d) => d.points.length || d.week.flat().length);
}
