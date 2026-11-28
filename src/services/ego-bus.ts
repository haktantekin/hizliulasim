import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { egoTimetableUrl, isEgoLineCode, parseEgoDetail, parseEgoDirectory, parseEgoVehicles } from '@/lib/egoBus';
import { createEgoSnapshotReader } from '@/lib/egoSnapshot';

const STATIC_REVALIDATE_SECONDS = 3600;
const CMS_REVALIDATE_SECONDS = 300;
const PRODUCTION_EGO_BASE = 'https://cms.hizliulasim.com/wp-content/uploads/hizliulasim-ego/';

function egoCmsBase() {
  return process.env.EGO_STATIC_BASE_URL?.trim()
    || (process.env.NODE_ENV === 'production' ? PRODUCTION_EGO_BASE : null);
}

async function requestEgo(url: string | URL, accept: string): Promise<Response> {
  const result = await fetch(url, { headers: { Accept: accept }, signal: AbortSignal.timeout(8_000) });
  if (!result.ok) throw new Error(`EGO HTTP ${result.status}`);
  return result;
}

const getDirectEgoBusLines = unstable_cache(async () => {
  const response = await requestEgo(egoTimetableUrl(), 'text/html');
  return parseEgoDirectory(await response.text());
}, ['ego-bus-directory-v1'], { revalidate: STATIC_REVALIDATE_SECONDS });

const getCmsEgoDirectory = unstable_cache((base: string) => createEgoSnapshotReader(base).directory(),
  ['ego-cms-directory-v1'], { revalidate: CMS_REVALIDATE_SECONDS });
const getCmsEgoLine = unstable_cache((base: string, code: string) => createEgoSnapshotReader(base).line(code),
  ['ego-cms-line-v1'], { revalidate: CMS_REVALIDATE_SECONDS });

export function getEgoBusLines() {
  const base = egoCmsBase();
  return base ? getCmsEgoDirectory(base) : getDirectEgoBusLines();
}

const getKnownEgoLine = unstable_cache(async (code: string) => {
  const response = await requestEgo(egoTimetableUrl(code), 'text/html');
  return parseEgoDetail(await response.text(), code);
}, ['ego-bus-detail-v1'], { revalidate: STATIC_REVALIDATE_SECONDS });

export const getEgoBusLine = cache(async (code: string) => {
  if (!isEgoLineCode(code)) return null;
  const base = egoCmsBase();
  if (base) return getCmsEgoLine(base, code);
  if (!(await getDirectEgoBusLines()).some((line) => line.code === code)) return null;
  return getKnownEgoLine(code);
});

export const getEgoVehicles = unstable_cache(async (code: string, firstStop: string) => {
  const url = new URL('https://egocptsrvand.ego.gov.tr/mblSrv14/service.asp');
  url.search = new URLSearchParams({ FNC: 'Otobus', HAT: code, DURAK: firstStop }).toString();
  const response = await requestEgo(url, 'application/json');
  return parseEgoVehicles(await response.json(), code);
}, ['ego-live-vehicles-v1'], { revalidate: 60 });
