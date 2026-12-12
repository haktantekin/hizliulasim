import Link from 'next/link';
import { after } from 'next/server';
import { unstable_cache } from 'next/cache';
import { Bus, ChevronRight, MapPin, TrainFront } from 'lucide-react';
import { loadActiveIettStaticPackage, readIettLineFromPackage } from '@/lib/iett-static/source';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import { loadGuidePoints } from '@/services/guide-points-cache';
import { getMetroSnapshot } from '@/services/metro';
import type { StopPageData } from './iett-page-data';
import { buildNearbyBusIndex, nearbyStopDetails } from './stop-nearby';

// Share compact coordinates across cold server instances. Only the nearest
// results are rendered, and the full index stays on the server.
const loadRows = unstable_cache(async () => {
  const snapshot = await loadActiveIettStaticPackage();
  const line = await readIettLineFromPackage(snapshot, '34G').catch(() => null);
  return {
    codes: line?.stops.map(row => row.DURAKKODU) ?? [],
    stops: snapshot.directory.stops.map(row =>
      [row.SDPICARETNO, row.SDURAKADI, row.YKOORDINATI, row.XKOORDINATI] as const),
  };
}, ['nearby-iett-stop-rows-v1'], { revalidate: 300 });

async function buildIndex() {
  const { codes, stops } = await loadRows();
  return buildNearbyBusIndex(stops.map(([SDPICARETNO, SDURAKADI, YKOORDINATI, XKOORDINATI]) =>
    ({ SDPICARETNO, SDURAKADI, YKOORDINATI, XKOORDINATI })), new Set(codes));
}

let index: { until: number; pending: ReturnType<typeof buildIndex> } | undefined;
function busIndex() {
  if (!index || index.until <= Date.now()) {
    const pending = buildIndex();
    index = { until: Date.now() + 300_000, pending };
    pending.catch(() => { if (index?.pending === pending) index = undefined; });
  }
  return index.pending;
}

// Coalesce simultaneous cold map requests, including background refreshes.
let guides: ReturnType<typeof loadGuidePoints> | undefined;
function guidePoints() {
  return guides ??= loadGuidePoints().finally(() => { guides = undefined; });
}

async function optional<T>(load: Promise<T>): Promise<T | undefined> {
  const pending = load.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      pending, new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 2200); }),
    ]);
    if (!result) after(async () => { await pending; });
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export default async function StopNearby({ stop }: { stop: StopPageData['stop'] }) {
  if (!coordinatesInRouteSearchArea(stop.YKOORDINATI, stop.XKOORDINATI)) return null;
  const [buses, metro, points] = await Promise.all([
    optional(busIndex()), optional(getMetroSnapshot()), optional(guidePoints()),
  ]);
  const nearby = nearbyStopDetails(stop, buses, metro, points);
  const sections = [
    { title: 'Yakındaki otobüs durakları', Icon: Bus, rows: nearby.buses },
    { title: 'Yakındaki istasyonlar', Icon: TrainFront, rows: nearby.transfers },
    { title: 'Yakındaki yerlerin ulaşım rehberleri', Icon: MapPin, rows: nearby.guides },
  ].filter(section => section.rows.length);
  if (!sections.length) return null;

  return (
    <section aria-labelledby="stop-nearby-title" className="mb-6">
      <h2 id="stop-nearby-title" className="text-base font-semibold text-brand-dark-blue">Durağın çevresi</h2>
      <p className="mt-1 mb-3 text-sm text-gray-600">
        Mesafeler kuş uçuşudur. Yürüyüş yolu ve istasyon girişine uzaklık farklı olabilir.
      </p>
      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
        {sections.map(({ title, Icon, rows }) => (
          <div key={title} className="rounded-xl border border-gray-200 bg-white">
            <h3 className="flex items-center gap-2 px-4 py-3 text-sm font-semibold text-brand-dark-blue">
              <Icon aria-hidden="true" className="size-4" /> {title}
            </h3>
            <ul className="divide-y divide-gray-100 border-t border-gray-100">
              {rows.map(({ label, href, badge, meters }) => (
                <li key={href}>
                  <Link href={href} prefetch={false}
                    className="flex min-h-12 items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-soft-blue">
                    <span className="min-w-0 flex-1 wrap-break-word font-medium text-gray-900">
                      {badge && <span className="mr-2 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-xs font-semibold text-brand-dark-blue">{badge}</span>}{' '}
                      {label}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-gray-600">{meters < 10 ? '10 m’den az' : meters + ' m'}</span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-gray-500" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
