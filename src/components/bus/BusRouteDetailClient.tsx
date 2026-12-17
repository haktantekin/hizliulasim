'use client';

import { Suspense, useState, useMemo, useEffect, useCallback, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import type { IETTPlanlananSefer, IETTHat, IETTDurakDetay } from '@/types/iett';
import { Clock, Bus, MapPin, Route, Info, ChevronDown, ChevronUp, CircleDot, Heart, Loader2 } from 'lucide-react';
import { useAppSelector } from '@/store/hooks';
import { useUpdateFavorite } from '@/hooks/useAuth';
import AuthModal from '@/components/ui/AuthModal';
import NearestStopAssistant from './NearestStopAssistant';
import Link from 'next/link';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import { buildCityBusDetailHeadings } from '@/lib/cityBusDetailHeadings';
import { buildDurakSlug } from '@/lib/slugify';
import IettDataFreshness from './IettDataFreshness';
import { PlannedDepartures, useServiceClock } from './PlannedDepartures';
import { parseIettFreshnessHeaders, type IettFreshness } from '@/lib/iett-static/presentation';
import type { IettStaticPath } from '@/lib/iett-static/contracts';
import { selectIettRoutePath } from './route-path';
import type { LinePageData } from './iett-page-data';
import type { LineJourney } from './line-journeys';
import LineJourneys from './LineJourneys';
import LineScheduleSummary from './LineScheduleSummary';
import NightTravel from './NightTravel';
import { lineDirections } from './line-directions';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import { loadBusRouteDetailResponses } from './bus-route-detail-data';
import IettLineAlerts from '@/components/iett/IettLineAlerts';
import { buildBusRouteTabs, type BusRouteTabId } from './bus-route-tabs';
import LiveVehiclePanel from './LiveVehiclePanel';
import { BusRouteDaySelector, BusRouteInfoCards, BusRouteStopCard, BusRouteTabBar, BusRouteTimeGrid } from './BusRouteDetailParts';
import { getIettDirectionLabel, getIettServiceDisplayCode, iettHospitalVariantCode, iettHospitalVariantParentCode, isIettRouteDirection } from '@/lib/iett-route-variant-codes';
import { getIett19vPatterns, groupIettRouteSchedules, hospitalRouteName, iett19vSource, iett19vSnapshotVersion } from './bus-route-variants';

const RouteMap = dynamic(() => import('./RouteMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[350px] bg-gray-100 rounded-xl animate-pulse flex items-center justify-center">
      <MapPin className="w-8 h-8 text-gray-300" />
    </div>
  ),
});

interface Props {
  hatKodu: string;
  wpContent?: string | null;
  initialData?: LinePageData;
  journeys?: LineJourney[];
}

const DAY_TYPE_LABELS: Record<string, string> = {
  C: 'Hafta İçi',
  I: 'Cumartesi',
  P: 'Pazar',
};

export type UserLocation =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'denied' }
  | { status: 'error' }
  | { status: 'active'; lat: number; lng: number };

export default function BusRouteDetailClient(props: Props) {
  return (
    <Suspense fallback={<BusRouteDetailSkeleton hatKodu={props.hatKodu} />}>
      <BusRouteDetailWithContext {...props} />
    </Suspense>
  );
}

function BusRouteDetailWithContext(props: Props) {
  const searchParams = useSearchParams();
  const directionParam = searchParams.get('yon');
  const direction = isIettRouteDirection(directionParam) ? directionParam : undefined;
  const stopParam = searchParams.get('durak');
  const stopCode = stopParam && /^\d{1,12}$/.test(stopParam) ? stopParam : undefined;
  const patternParam = searchParams.get('varyant');
  const patternId = patternParam && /^[a-f0-9]{64}$/.test(patternParam) ? patternParam : undefined;

  return <BusRouteDetail key={JSON.stringify([props.hatKodu, props.initialData?.freshness.version, direction, stopCode, patternId])} {...props} direction={direction} stopCode={stopCode} patternId={patternId} />;
}

function BusRouteDetail({ hatKodu, wpContent, initialData, journeys, direction, stopCode, patternId }: Props & {
  direction?: string; stopCode?: string; patternId?: string;
}) {
  const isHospitalVariant = hatKodu === iettHospitalVariantCode;
  const supportsVariantMap = isHospitalVariant || hatKodu === iettHospitalVariantParentCode;
  const sourceCode = isHospitalVariant ? iettHospitalVariantParentCode : hatKodu;
  const [hat, setHat] = useState<IETTHat | null>(initialData?.line ?? null);
  const [seferler, setSeferler] = useState<IETTPlanlananSefer[]>(() =>
    initialData?.schedules.flatMap(({ first, rest }) => [first, ...rest.map(DT => ({ ...first, DT }))]) ?? []);
  const [duraklar, setDuraklar] = useState<IETTDurakDetay[]>(initialData?.stops ?? []);
  const [paths, setPaths] = useState<IettStaticPath[]>([]);
  const [dataLoading, setDataLoading] = useState(!initialData);
  const [dataError, setDataError] = useState(false);
  const [freshness, setFreshness] = useState<IettFreshness | null>(initialData?.freshness ?? null);

  const [activeTab, setActiveTab] = useState<BusRouteTabId>(direction || stopCode || patternId ? 'route' : 'schedule');
  const [selectedPatternId, setSelectedPatternId] = useState(patternId);
  const clock = useServiceClock();
  const [selectedDayType, setSelectedDayType] = useState<string>();
  const [chosenDirection, setChosenDirection] = useState<string>();
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Request location only from the explicit live or nearest-stop controls.
  const [userLocation, setUserLocation] = useState<UserLocation>({ status: 'idle' });

  const requestLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setUserLocation({ status: 'error' });
      return;
    }
    setUserLocation({ status: 'loading' });
    requestCurrentPosition(
      navigator.geolocation,
      (pos) => setUserLocation({ status: 'active', lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => setUserLocation({ status: err.code === err.PERMISSION_DENIED ? 'denied' : 'error' }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }, []);

  // Favorites
  const { isAuthenticated, favorites } = useAppSelector((state) => state.user);
  const updateFavorite = useUpdateFavorite();
  const displayLineCode = isHospitalVariant ? hatKodu : (hat?.SHATKODU ?? hatKodu);
  const displayLineName = isHospitalVariant ? hospitalRouteName : (hat?.SHATADI ?? '');
  const isFavorite = isAuthenticated && favorites.routes.some((r) => r.id === displayLineCode);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Retry in the browser only if the static service was unavailable during rendering.
  useEffect(() => {
    if (initialData) return;
    async function fetchData() {
      setDataLoading(true);
      setDataError(false);
      setHat(null);
      setSeferler([]);
      setDuraklar([]);
      setPaths([]);
      try {
        const { hatRes, seferRes, durakRes, pathRes } = await loadBusRouteDetailResponses(sourceCode);

        const freshnessResponse = [seferRes, hatRes, durakRes, pathRes]
          .find((result): result is PromiseFulfilledResult<Response> => result.status === 'fulfilled' && result.value.ok);
        if (freshnessResponse) setFreshness(parseIettFreshnessHeaders(freshnessResponse.value.headers));

        if (hatRes.status === 'fulfilled' && hatRes.value.ok) {
          const hatData = await hatRes.value.json();
          if (Array.isArray(hatData) && hatData.length > 0) {
            setHat(hatData[0]);
          }
        } else {
          setDataError(true);
        }

        if (seferRes.status === 'fulfilled' && seferRes.value.ok) {
          setSeferler(await seferRes.value.json());
        }

        if (durakRes.status === 'fulfilled' && durakRes.value.ok) {
          setDuraklar(await durakRes.value.json());
        }

        if (pathRes.status === 'fulfilled' && pathRes.value.ok) {
          setPaths(await pathRes.value.json());
        }
      } catch {
        setDataError(true);
      } finally {
        setDataLoading(false);
      }
    }
    fetchData();
  }, [initialData, sourceCode]);

  // Keep map coordinates off the initial page. A failed map request must not erase the timetable.
  useEffect(() => {
    if (!initialData || activeTab !== 'route' || paths.length || isHospitalVariant) return;
    const controller = new AbortController();
    void fetch('/api/iett/guzergah?hatKodu=' + encodeURIComponent(sourceCode), { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || parseIettFreshnessHeaders(response.headers)?.version !== initialData.freshness.version) return;
        const coordinates = await response.json();
        if (!controller.signal.aborted && Array.isArray(coordinates)) setPaths(coordinates);
      })
      .catch(() => { /* RouteMap can use stop coordinates instead. */ });
    return () => controller.abort();
  }, [activeTab, initialData, isHospitalVariant, paths.length, sourceCode]);

  const relevantSchedules = useMemo(() => isHospitalVariant
    ? seferler.filter((sefer) => getIettServiceDisplayCode(sefer.SHATKODU, sefer.SGUZERAH) === iettHospitalVariantCode)
    : seferler, [isHospitalVariant, seferler]);
  const groupedSchedule = useMemo(() => groupIettRouteSchedules(relevantSchedules, supportsVariantMap), [relevantSchedules, supportsVariantMap]);
  const dayTypes = useMemo(() => [...new Set(relevantSchedules.map((sefer) => sefer.SGUNTIPI))], [relevantSchedules]);
  const effectiveDay = selectedDayType ?? clock?.day ?? dayTypes[0];
  const dayOptions = clock && dayTypes.length && !dayTypes.includes(clock.day) ? [clock.day, ...dayTypes] : dayTypes;
  const filteredSchedule = groupedSchedule.filter((group) => group.dayType === effectiveDay);

  const chosenGroup = filteredSchedule.find(g => g.directionKey === chosenDirection)
    ?? filteredSchedule.find(g => g.direction === direction) ?? filteredSchedule[0];
  const groupLabel = (g: (typeof groupedSchedule)[number]) =>
    getIettDirectionLabel(g.direction) + (supportsVariantMap ? ' · ' + g.routeName : '');

  const routeVariants = useMemo(() => getIett19vPatterns(hatKodu, seferler), [hatKodu, seferler]);
  const nightRoutes = useMemo(() => {
    if (supportsVariantMap && freshness?.version !== iett19vSnapshotVersion) return [];
    const stops = supportsVariantMap
      ? routeVariants.filter(r => r.displayCode === hatKodu && r.group !== 'ring').flatMap(r => r.stops)
      : duraklar;
    return lineDirections(hatKodu, stops).filter(route => route.stops.every(s =>
      coordinatesInRouteSearchArea(s.YKOORDINATI, s.XKOORDINATI)));
  }, [duraklar, freshness?.version, hatKodu, routeVariants, supportsVariantMap]);
  const activeVariant = selectedPatternId
    ? routeVariants.find(({ id }) => id === selectedPatternId)
    : routeVariants.find((variant) => (!direction || variant.direction === direction)
      && (!stopCode || variant.stops.some((stop) => stop.DURAKKODU === stopCode)));
  const needsExactVariant = isHospitalVariant || (supportsVariantMap && (Boolean(selectedPatternId || stopCode) || routeVariants.length > 0));
  const displayedStops = activeVariant?.stops ?? (needsExactVariant ? [] : duraklar);
  const displayedPaths = activeVariant ? [activeVariant.path] : (needsExactVariant ? [] : paths);
  const initialDirection = activeVariant?.direction ?? direction;
  const initialStop = displayedStops.some((stop) => stop.DURAKKODU === stopCode && (!initialDirection || stop.YON === initialDirection))
    ? stopCode : undefined;

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Hat info cards
  const formatDuration = (minutes: number) => {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    if (h > 0) return `${h} saat ${m} dk`;
    return `${m} dk`;
  };

  if (dataLoading) return <BusRouteDetailSkeleton hatKodu={hatKodu} activeTab={activeTab} />;

  if (dataError || !hat) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <Bus className="w-16 h-16 text-gray-300 mb-4" />
        <h2 className="text-xl font-bold text-gray-700 mb-2">
          Hat Bilgisi {dataError ? 'Alınamadı' : 'Bulunamadı'}
        </h2>
        <p className="text-sm text-gray-500 mb-6">
          {dataError
            ? 'Otobüs veri paketi yüklenemedi. Lütfen daha sonra tekrar deneyin.'
            : (
              <>
                <span className="font-semibold">{hatKodu}</span> kodlu otobüs hattı İETT sisteminde bulunamadı.
                <br />
                Hat kodu doğru yazıldığından emin olun veya farklı bir hat arayın.
              </>
            )}
        </p>
        <Link
          href="/otobus-hatlari"
          className="px-5 py-2.5 bg-brand-soft-blue text-white rounded-xl text-sm font-medium hover:bg-brand-dark-blue transition-colors"
        >
          Tüm Hatları Görüntüle
        </Link>
      </div>
    );
  }

  const lineInfo = (
    <details className="rounded-xl border border-slate-200 bg-white px-3 pb-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand-dark-blue">Hat bilgileri ve favoriler ▾</summary>
      <div className="space-y-3">
        {/* Favorite Button */}
        <div className="flex justify-start">
          <button
            onClick={() => {
              if (!isAuthenticated) { setAuthModalOpen(true); return; }
              updateFavorite.mutate({
                type: 'routes',
                action: isFavorite ? 'remove' : 'add',
                item: { id: displayLineCode, name: displayLineName },
              });
            }}
            disabled={updateFavorite.isPending}
            className={`flex min-h-11 items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              isFavorite
                ? 'bg-orange-50 text-brand-orange hover:bg-orange-100'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <Heart className={`w-4 h-4 ${isFavorite ? 'fill-brand-orange' : ''}`} />
            {isFavorite ? 'Favorilerimde' : 'Favorilere Ekle'}
          </button>
        </div>
        <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

        {isHospitalVariant ? (
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
            <span className="font-semibold text-gray-900">{displayLineName}</span>
            <a href={iett19vSource} target="_blank" rel="noreferrer" className="text-brand-soft-blue hover:underline">İETT hat bilgileri</a>
          </p>
        ) : <BusRouteInfoCards items={[
          { label: 'Hat Kodu', value: hat.SHATKODU, icon: Bus },
          { label: 'Hat Uzunluğu', value: `${hat.HAT_UZUNLUGU.toFixed(1)} km`, icon: Route },
          { label: 'Sefer Süresi', value: formatDuration(hat.SEFER_SURESI), icon: Clock },
          ...(hat.TARIFE?.trim() && hat.TARIFE !== '—' ? [{ label: 'Tarife', value: hat.TARIFE, icon: Info, compact: true }] : []),
        ]} />}
      </div>
    </details>
  );
  const headings = buildCityBusDetailHeadings('İstanbul', hatKodu);
  return (
    <div className="space-y-3 md:space-y-6">
      {activeTab !== 'schedule' && <IettLineAlerts lineCode={hat.SHATKODU} />}

      <BusRouteTabBar
        tabs={buildBusRouteTabs({
          lineCode: displayLineCode,
          stopCount: displayedStops.length,
          hasWpContent: Boolean(wpContent),
          hasLive: !isHospitalVariant,
        })}
        activeTab={activeTab}
        stopCount={displayedStops.length}
        onChange={setActiveTab}
      />

      {activeTab !== 'schedule' && lineInfo}

      {/* Tab Content */}
      {activeTab === 'info' && wpContent && (
        <article className="post-detail prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: wpContent }} />
      )}

      <IstanbulBusTabSection id="route" activeTab={activeTab} title={headings.route}>
        {activeTab === 'route' && (
          <div className="space-y-4">
            {routeVariants.length > 0 && (
              <label className="block space-y-1.5 text-sm font-medium text-gray-800">
                <span>Güzergâh ve yön</span>
                <select
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-brand-soft-blue"
                  value={activeVariant?.id ?? ''}
                  onChange={(event) => setSelectedPatternId(event.target.value)}
                >
                  {!activeVariant && <option value="" disabled>Güzergâh seçin</option>}
                  {routeVariants.map((variant) => (
                    <option key={variant.id} value={variant.id}>
                      {variant.displayCode} · {getIettDirectionLabel(variant.direction)} · {variant.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <RouteStopsTab key={activeVariant?.id} paths={displayedPaths} duraklar={displayedStops}
              userLocation={userLocation} initialDirection={initialDirection} initialStopCode={initialStop} />
          </div>
        )}
      </IstanbulBusTabSection>

      {activeTab === 'live' && !isHospitalVariant && (
        <LiveVehiclePanel
          lineCode={hat.SHATKODU}
          stops={supportsVariantMap ? [] : duraklar}
          hasApproachingVehicles={!supportsVariantMap}
          userLocation={userLocation}
          onRequestLocation={requestLocation}
        />
      )}

      {activeTab === 'nearest' && (
        <div className="space-y-3">
          {userLocation.status === 'idle' && (
            <button type="button" onClick={requestLocation} className="min-h-11 rounded-lg bg-brand-soft-blue px-4 py-2 text-sm font-medium text-white">
              Konumumu kullan
            </button>
          )}
          {userLocation.status === 'loading' && (
            <div className="flex items-center gap-2 bg-brand-light-blue/20 border border-brand-soft-blue/20 rounded-xl px-4 py-2.5">
              <Loader2 className="w-4 h-4 text-brand-soft-blue animate-spin" />
              <span className="text-sm text-gray-600">Konumunuz alınıyor...</span>
            </div>
          )}
          {(userLocation.status === 'denied' || userLocation.status === 'error') && (
            <div className="flex items-center justify-between bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5">
              <span className="text-sm text-gray-500">
                {userLocation.status === 'denied' ? 'Konum izni reddedildi.' : 'Konum alınamadı.'}
              </span>
              <button onClick={requestLocation} className="min-h-11 text-xs text-brand-soft-blue hover:underline">Tekrar Dene</button>
            </div>
          )}
          <NearestStopAssistant
            duraklar={displayedStops}
            userLocation={userLocation}
          />
        </div>
      )}

      <IstanbulBusTabSection id="schedule" activeTab={activeTab} title={headings.schedule}>
        {activeTab === 'schedule' && (
          <div className="space-y-4">
            {/* Day Type Selector */}
            {dayTypes.length > 0 && (
              <BusRouteDaySelector days={dayOptions.map(value => ({ value, label: DAY_TYPE_LABELS[value] || value }))}
                selected={effectiveDay} onChange={setSelectedDayType} />
            )}

            {chosenGroup && filteredSchedule.length > 1 && (
              <div role="group" aria-label="Kalkış yönü" className="grid grid-cols-2 gap-2">
                {filteredSchedule.map(group => (
                  <button key={group.key} type="button" aria-pressed={chosenGroup.key === group.key}
                    onClick={() => setChosenDirection(group.directionKey)}
                    className="min-h-11 rounded-lg border border-slate-200 px-2 py-1.5 text-sm font-semibold text-brand-dark-blue aria-pressed:border-brand-soft-blue aria-pressed:bg-blue-50">
                    {groupLabel(group)}
                  </button>
                ))}
              </div>
            )}
            {chosenGroup && clock && effectiveDay === clock.day && (
              <PlannedDepartures clock={clock} times={chosenGroup.times}
                previous={groupedSchedule.find(g => g.dayType === clock.previousDay && g.directionKey === chosenGroup.directionKey)?.times}
                label={groupLabel(chosenGroup) + ' · İlk duraktan planlı kalkışlar'} />
            )}
            <IettLineAlerts lineCode={hat.SHATKODU} />
            <IettDataFreshness freshness={freshness} />
            {lineInfo}
            {filteredSchedule.length === 0 ? (
              <div className="text-center py-8 text-gray-500">
                {DAY_TYPE_LABELS[effectiveDay] || 'Bu gün'} için sefer bilgisi bulunamadı.
              </div>
            ) : (
              [...filteredSchedule].sort((a, b) => Number(b === chosenGroup) - Number(a === chosenGroup)).map((group) => {
                const groupKey = group.key;
                const isExpanded = expandedGroups.has(groupKey) || group.times.length <= 12;
                const displayTimes = isExpanded ? group.times : group.times.slice(0, 12);

                return (
                  <div key={groupKey} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
                    <button
                      disabled={group.times.length <= 12}
                      aria-expanded={group.times.length > 12 ? isExpanded : undefined}
                      onClick={() => toggleGroup(groupKey)}
                      className="w-full flex items-center justify-between p-4 hover:bg-gray-50 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold ${
                          group.direction === 'D' ? 'bg-brand-soft-blue' : 'bg-brand-green'
                        }`}>
                          {group.direction === 'D' ? 'G' : 'D'}
                        </div>
                        <div className="text-left">
                          <div className="font-medium text-sm">
                            {supportsVariantMap && `${group.displayCode} · `}{getIettDirectionLabel(group.direction)} · {group.routeName}
                          </div>
                          <div className="text-xs text-gray-500">
                            {group.times.length} sefer • {group.serviceType && `${group.serviceType} • `}
                            İlk: {group.times[0]} - Son: {group.times[group.times.length - 1]}
                          </div>
                        </div>
                      </div>
                      {group.times.length > 12 && (
                        isExpanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />
                      )}
                    </button>
                    <div className="px-4 pb-4">
                      <BusRouteTimeGrid times={displayTimes} />
                      {!isExpanded && group.times.length > 12 && (
                        <noscript><p>{group.times.slice(12).join(' · ')}</p></noscript>
                      )}
                      {routeVariants.some(({ id }) => id === group.patternId) && (
                        <button type="button" onClick={() => {
                          setSelectedPatternId(group.patternId);
                          setActiveTab('route');
                        }} className="mt-2 mr-3 text-xs font-medium text-brand-soft-blue hover:underline">
                          Bu güzergâhı aç
                        </button>
                      )}
                      {!isExpanded && group.times.length > 12 && (
                        <button
                          onClick={() => toggleGroup(groupKey)}
                          className="mt-2 text-xs text-brand-soft-blue hover:underline"
                        >
                          +{group.times.length - 12} sefer daha göster
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            {(Boolean(journeys?.length) || nightRoutes.length > 0) && (
              <nav aria-label="Hat sayfasında hızlı erişim" className="flex flex-wrap gap-x-4 text-sm font-medium text-brand-dark-blue underline decoration-blue-200 underline-offset-4">
                {relevantSchedules.some(s => s.SGUZERAH?.trim() && DAY_TYPE_LABELS[s.SGUNTIPI]
                  && getIettServiceDisplayCode(s.SHATKODU, s.SGUZERAH) === hatKodu) && (
                  <a className="py-2" href="#line-frequency">Sefer sıklığı</a>
                )}
                {nightRoutes.length > 0 && <a className="py-2" href="#night-travel">Son sefer ve gece ulaşımı</a>}
                {journeys?.some(r => r.alternatives.length > 0) && (
                  <a className="py-2" href="#line-alternatives">Alternatif hatlar</a>
                )}
                {journeys?.some(r => r.transfers.length || r.places.length) && (
                  <a className="py-2" href="#line-nearby">Aktarma ve çevre</a>
                )}
              </nav>
            )}
            {dayTypes.filter(day => day !== effectiveDay).map(day => (
              <details key={day} className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
                <summary className="cursor-pointer font-medium text-brand-dark-blue">
                  {DAY_TYPE_LABELS[day] || day} kalkış saatleri
                </summary>
                {groupedSchedule.filter(group => group.dayType === day).map(group => (
                  <div key={group.key} className="mt-3">
                    <h3 className="font-medium">{getIettDirectionLabel(group.direction)} · {group.routeName}</h3>
                    <p className="mt-1 leading-7 text-gray-700">{group.times.join(' · ')}</p>
                  </div>
                ))}
              </details>
            ))}
            <LineStopDirectory stops={displayedStops} variants={routeVariants} />
            <LineScheduleSummary code={hatKodu} schedules={relevantSchedules} />
            {nightRoutes.length > 0 && <NightTravel code={hatKodu} routes={nightRoutes} schedules={relevantSchedules}
              initialDirection={initialDirection} initialStop={initialStop} />}
            {journeys?.length ? <LineJourneys code={hatKodu} routes={journeys} /> : null}
          </div>
        )}
      </IstanbulBusTabSection>
    </div>
  );
}

// Native disclosure keeps every scheduled direction navigable without the map or JavaScript.
function LineStopDirectory({ stops, variants }: {
  stops: IETTDurakDetay[]; variants: ReturnType<typeof getIett19vPatterns>;
}) {
  const routes = variants.length ? variants : [...new Set(stops.map(stop => stop.YON))].map(direction => {
    const ordered = stops.filter(stop => stop.YON === direction).sort((a, b) => a.SIRANO - b.SIRANO);
    return { id: direction, direction, title: ordered[0]?.YON_ADI, stops: ordered };
  });
  if (!routes.length) return null;
  return (
    <div className="space-y-2">
      {routes.map(route => (
        <details key={route.id} className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-medium text-brand-dark-blue">
            {getIettDirectionLabel(route.direction)} durakları{route.title && ' · ' + route.title} ({route.stops.length})
          </summary>
          <ol className="mt-3 list-inside list-decimal gap-x-6 sm:columns-2">
            {route.stops.map(stop => (
              <li key={stop.DURAKKODU + '-' + stop.SIRANO} className="break-inside-avoid py-1">
                <Link href={'/otobus-duraklari/' + buildDurakSlug(stop.DURAKADI, stop.DURAKKODU)}
                  prefetch={false} className="text-brand-soft-blue underline underline-offset-2">
                  {stop.DURAKADI} ({stop.DURAKKODU})
                </Link>
              </li>
            ))}
          </ol>
        </details>
      ))}
    </div>
  );
}

function IstanbulBusTabSection({ id, activeTab, title, children }: {
  id: 'route' | 'schedule';
  activeTab: BusRouteTabId;
  title: string;
  children: ReactNode;
}) {
  const headingId = `istanbul-${id}-title`;
  return (
    <section hidden={activeTab !== id} aria-labelledby={headingId} className="space-y-4">
      <h2 id={headingId} className="max-md:sr-only text-lg font-semibold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

function BusRouteDetailSkeleton({ hatKodu, activeTab = 'schedule' }: { hatKodu: string; activeTab?: BusRouteTabId }) {
  const headings = buildCityBusDetailHeadings('İstanbul', hatKodu);
  const placeholder = (
    <div className="space-y-3 animate-pulse" aria-hidden="true">
      {[...Array(3)].map((_, i) => <div key={i} className="bg-gray-100 rounded-xl h-24" />)}
    </div>
  );

  return (
    <div data-line-page className="space-y-4" aria-busy="true">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 animate-pulse" aria-hidden="true">
        {[...Array(4)].map((_, i) => <div key={i} className="bg-gray-100 rounded-xl p-4 h-20" />)}
      </div>
      <div className="flex gap-2 border-b border-gray-200 pb-2 animate-pulse" aria-hidden="true">
        {[...Array(3)].map((_, i) => <div key={i} className="bg-gray-100 rounded h-9 w-32" />)}
      </div>
      <IstanbulBusTabSection id="route" activeTab={activeTab} title={headings.route}>
        {activeTab === 'route' && placeholder}
      </IstanbulBusTabSection>
      <IstanbulBusTabSection id="schedule" activeTab={activeTab} title={headings.schedule}>
        {activeTab === 'schedule' && placeholder}
      </IstanbulBusTabSection>
    </div>
  );
}

// ==========================================
// Güzergah / Duraklar Tab Component
// ==========================================

function RouteStopsTab({ paths, duraklar, userLocation, initialDirection, initialStopCode }: {
  paths: IettStaticPath[]; duraklar: IETTDurakDetay[]; userLocation: UserLocation;
  initialDirection?: string; initialStopCode?: string;
}) {
  const [requestedDirection, setRequestedDirection] = useState(initialDirection ?? 'D');
  // Undefined follows the requested location. Null explicitly shows the whole line.
  const [manualStop, setManualStop] = useState<string | null | undefined>(initialStopCode);
  const [showPastStops, setShowPastStops] = useState(false);

  // Group stops by direction
  const directions = useMemo(() => {
    const dirSet = new Set(duraklar.map((d) => d.YON));
    return Array.from(dirSet);
  }, [duraklar]);

  const selectedDirection = directions.includes(requestedDirection) ? requestedDirection : (directions[0] ?? requestedDirection);
  const selectDirection = (direction: string) => {
    if (direction === selectedDirection) return;
    setRequestedDirection(direction);
    setManualStop(undefined);
    setShowPastStops(false);
  };

  // All stops in selected direction sorted
  const allDirectionStops = useMemo(() => {
    return duraklar
      .filter((d) => d.YON === selectedDirection)
      .sort((a, b) => a.SIRANO - b.SIRANO);
  }, [duraklar, selectedDirection]);

  const routePath = useMemo(
    () => selectIettRoutePath(paths, duraklar, selectedDirection),
    [paths, duraklar, selectedDirection],
  );

  // Auto-select nearest stop when location is active
  const userStopCode = useMemo(() => {
    if (manualStop !== undefined) return manualStop;
    if (userLocation.status !== 'active' || allDirectionStops.length === 0) return null;

    let minDist = Infinity;
    let closestCode: string | null = null;
    for (const stop of allDirectionStops) {
      if (!stop.YKOORDINATI || !stop.XKOORDINATI || !isFinite(stop.YKOORDINATI) || !isFinite(stop.XKOORDINATI)) continue;
      const R = 6371000;
      const toRad = (d: number) => (d * Math.PI) / 180;
      const dLat = toRad(stop.YKOORDINATI - userLocation.lat);
      const dLon = toRad(stop.XKOORDINATI - userLocation.lng);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(userLocation.lat)) * Math.cos(toRad(stop.YKOORDINATI)) * Math.sin(dLon / 2) ** 2;
      const dist = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (dist < minDist) {
        minDist = dist;
        closestCode = stop.DURAKKODU;
      }
    }
    return closestCode;
  }, [userLocation, allDirectionStops, manualStop]);

  // User stop index
  const userStopIndex = useMemo(() => {
    if (!userStopCode) return -1;
    return allDirectionStops.findIndex((d) => d.DURAKKODU === userStopCode);
  }, [allDirectionStops, userStopCode]);

  // Visible stops: if user selected a stop, filter past ones
  const filteredStops = useMemo(() => {
    if (!userStopCode || userStopIndex === -1 || showPastStops) return allDirectionStops;
    return allDirectionStops.filter((_, idx) => idx >= userStopIndex);
  }, [allDirectionStops, userStopCode, userStopIndex, showPastStops]);

  // Count of hidden past stops
  const pastStopCount = userStopCode && userStopIndex > 0 ? userStopIndex : 0;

  if (duraklar.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        <MapPin className="w-10 h-10 mx-auto mb-2 text-gray-300" />
        <p>Bu hat için güzergah bilgisi bulunamadı.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Direction selector */}
      {directions.length > 1 && (
        <div className="flex gap-2 flex-wrap">
          {directions.map((dir) => {
            const stopsInDir = duraklar.filter((d) => d.YON === dir);
            const yonAdi = stopsInDir[0]?.YON_ADI;
            return (
              <button
                key={dir}
                onClick={() => selectDirection(dir)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  selectedDirection === dir
                    ? 'bg-brand-soft-blue text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {getIettDirectionLabel(dir)}{yonAdi ? ` - ${yonAdi}` : ''} ({stopsInDir.length} durak)
              </button>
            );
          })}
        </div>
      )}

      {/* User stop selector */}
      <div className="bg-brand-light-blue/20 border border-brand-soft-blue/20 rounded-xl p-3">
        <label htmlFor="bus-route-boarding-stop" className="text-xs font-medium text-gray-700 block mb-1.5">
          <CircleDot className="w-3.5 h-3.5 inline mr-1 text-brand-soft-blue" />
          Bulunduğunuz veya bineceğiniz durak
        </label>
        <select
          id="bus-route-boarding-stop"
          value={userStopCode || ''}
          onChange={(e) => {
            setManualStop(e.target.value || null);
            setShowPastStops(false);
          }}
          className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-soft-blue/30 focus:border-brand-soft-blue"
        >
          <option value="">Durak seçin (tüm durakları göster)</option>
          {allDirectionStops.map((s) => (
              <option key={`${s.DURAKKODU}-${s.SIRANO}`} value={s.DURAKKODU}>
              {s.SIRANO}. {s.DURAKADI} ({s.DURAKKODU})
            </option>
          ))}
        </select>
      </div>

      {/* Route map */}
      {allDirectionStops.length > 0 && (
        <RouteMap duraklar={duraklar} selectedDirection={selectedDirection} path={routePath} />
      )}

      {/* Stops count + past stops toggle */}
      <div className="flex items-center justify-between">
        <div className="text-sm text-gray-500">
          {filteredStops.length} durak{pastStopCount > 0 && !showPastStops && (
            <span className="text-xs text-gray-400 ml-1">({pastStopCount} geçmiş durak gizlendi)</span>
          )}
        </div>
        {pastStopCount > 0 && (
          <button
            onClick={() => setShowPastStops((p) => !p)}
            className="text-xs text-brand-soft-blue hover:underline flex items-center gap-1"
          >
            {showPastStops ? (
              <><ChevronUp className="w-3.5 h-3.5" /> Geçmiş durakları gizle</>
            ) : (
              <><ChevronDown className="w-3.5 h-3.5" /> Geçmiş durakları göster</>
            )}
          </button>
        )}
      </div>

      {/* Stops list - timeline style */}
      <div className="relative">
        {filteredStops.map((stop, idx) => {
          const globalIdx = allDirectionStops.findIndex((d) => d.DURAKKODU === stop.DURAKKODU);
          return (
            <BusRouteStopCard
              key={`${stop.DURAKKODU}-${idx}`}
              code={stop.DURAKKODU}
              name={stop.DURAKADI}
              detail={stop.ILCEADI}
              order={stop.SIRANO}
              href={`/otobus-duraklari/${buildDurakSlug(stop.DURAKADI, stop.DURAKKODU)}`}
              first={idx === 0}
              last={idx === filteredStops.length - 1}
              selected={stop.DURAKKODU === userStopCode}
              passed={userStopIndex > 0 && globalIdx < userStopIndex}
            />
          );
        })}
      </div>
    </div>
  );
}
