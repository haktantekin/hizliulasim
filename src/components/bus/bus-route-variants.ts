import catalog from '@/data/iett-19v-patterns.snapshot.json';
import type { IettStaticPath } from '@/lib/iett-static/contracts';
import {
  getIettServiceDisplayCode, iettHospitalVariantCode, iettHospitalVariantParentCode, isIettRouteDirection,
} from '@/lib/iett-route-variant-codes';
import type { IETTDurakDetay, IETTPlanlananSefer } from '@/types/iett';

export const hospitalRouteName = 'Veysel Karani / Samandıra – Şehit Prof. Dr. İlhan Varank Hastanesi';
export const iett19vSource = 'https://iett.istanbul/RouteDetail?hkod=19V';
export const iett19vSnapshotVersion = catalog.iettVersion;

export const iett19vPatterns = catalog.patterns.flatMap((pattern) => {
  const { direction } = pattern;
  if (!isIettRouteDirection(direction)) return [];
  const points = pattern.stops.map((index) => catalog.stops[index]);
  const origin = points[0].name;
  const terminal = points[points.length - 1].name;
  const displayCode = getIettServiceDisplayCode(iettHospitalVariantParentCode, pattern.id);
  const title = pattern.group === 'ring' ? `${origin} → ${terminal} (ring)` : `${origin} → ${terminal}`;
  const stops: IETTDurakDetay[] = points.map(({ code, name, latitude, longitude }, index) => ({
    HATKODU: displayCode, YON: direction, YON_ADI: terminal, SIRANO: index + 1,
    DURAKKODU: code, DURAKADI: name, YKOORDINATI: latitude, XKOORDINATI: longitude,
    DURAKTIPI: '', ILCEADI: '', ISLETMEALTBOLGE: '', ISLETMEBOLGE: '',
  }));
  const path: IettStaticPath = {
    direction, quality: 'approximate', coordinates: points.map(({ latitude, longitude }) => [latitude, longitude]),
  };
  return [{ id: pattern.id, direction, group: pattern.group, displayCode, title, stops, path }];
}).sort((left, right) => Number(right.group === 'main') - Number(left.group === 'main'));

export function getIett19vPatterns(code: string, schedules: readonly IETTPlanlananSefer[]) {
  if (code !== iettHospitalVariantCode && code !== iettHospitalVariantParentCode) return [];
  const activePatterns = new Set(schedules.map(({ SGUZERAH }) => SGUZERAH));
  return iett19vPatterns.filter(({ id, displayCode }) =>
    activePatterns.has(id) && (code !== iettHospitalVariantCode || displayCode === code));
}

export function groupIettRouteSchedules(schedules: readonly IETTPlanlananSefer[], separatePatterns: boolean) {
  const groups = new Map<string, {
    key: string; directionKey: string; patternId: string; direction: string; dayType: string; times: string[];
    routeName: string; displayCode: string; serviceType: string;
  }>();
  for (const sefer of schedules) {
    const headsign = sefer.GUZERGAH_ISARETI?.trim();
    const key = JSON.stringify(separatePatterns
      ? [sefer.SYON, sefer.SGUNTIPI, sefer.SGUZERAH, headsign]
      : [sefer.SYON, sefer.SGUNTIPI]);
    let group = groups.get(key);
    if (!group) {
      const pattern = sefer.SHATKODU === iettHospitalVariantParentCode
        ? iett19vPatterns.find(({ id }) => id === sefer.SGUZERAH) : undefined;
      group = {
        key, directionKey: separatePatterns ? JSON.stringify([sefer.SYON, sefer.SGUZERAH, headsign]) : sefer.SYON,
        patternId: sefer.SGUZERAH, direction: sefer.SYON, dayType: sefer.SGUNTIPI, times: [],
        routeName: pattern?.title ?? ((separatePatterns && headsign) || sefer.HATADI),
        displayCode: getIettServiceDisplayCode(sefer.SHATKODU, sefer.SGUZERAH), serviceType: sefer.SSERVISTIPI || '',
      };
      groups.set(key, group);
    }
    group.times.push(sefer.DT);
  }
  for (const group of groups.values()) group.times.sort();
  return [...groups.values()];
}
