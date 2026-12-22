export type Sailing = {
  time: string;
  destinations: string[];
  car: boolean;
  note: string;
  cancelled: boolean;
};
export type Journey = Sailing & { arrival?: string };
export type Schedule = { rows: Journey[]; saved?: string };

function time(value: unknown) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value))
    throw Error('Geçersiz saat');
  return value.slice(0, 5);
}

function journey(row: unknown[], train: boolean, cancelled = false): Journey {
  const base = { time: time(row[0]), destinations: [] as string[], car: false, note: '', cancelled };
  if (train) return { ...base, arrival: time(row[1]) };
  if (!Array.isArray(row[1]) || !row[1].length || row[1].some((v) => typeof v !== 'string' || !v))
    throw Error('Eksik iskele');
  return {
    ...base,
    destinations: row[1],
    car: row[2] === true,
    note: typeof row[3] === 'string' ? row[3].trim() : '',
  };
}

export function savedSchedule(data: unknown, train: boolean) {
  if (!Array.isArray(data)) throw Error('Tarife yok');
  return data.map((row) => journey(row, train));
}

export function readSchedule(data: unknown, train: boolean, from: number, to: number): Journey[] {
  if (train) {
    if (!Array.isArray(data)) throw Error('Eksik tarife');
    return data.map((x) => {
      if (x.HareketIstasyonId !== from || x.VarisIstasyonId !== to) throw Error('Farklı güzergâh');
      return journey([x.HareketSaati, x.VarisSaati], true);
    });
  }
  const result = data as {
    gunId: number;
    iskeleId: number;
    seferler: {
      KalkisSaati: string;
      VarisYerleri: { iskeleAdi: string }[];
      arabaliVapurSeferi: boolean;
      Aciklama?: string;
      IptalMi?: boolean;
      IptalAciklama?: string;
    }[];
  };
  if (result?.iskeleId !== from || result?.gunId !== to || !Array.isArray(result?.seferler))
    throw Error('Farklı tarife');
  return result.seferler.map((x) =>
    journey(
      [
        x.KalkisSaati,
        x.VarisYerleri.map((v) => v.iskeleAdi),
        x.arabaliVapurSeferi,
        x.IptalAciklama?.trim() || x.Aciklama,
      ],
      false,
      x.IptalMi === true,
    ),
  );
}
