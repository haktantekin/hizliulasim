'use client';

import { useParkingLayer } from './useParkingLayer';
import { useFuelLayer } from './useFuelLayer';
import { useDirectoryLayers, type DirectoryLayer } from './useDirectoryLayers';
import DirectionsMap from './DirectionsMap';
import { LibraryBig, ShoppingBasket, CarTaxiFront, Wheat, Wifi, Package, Banknote, Stethoscope, BusFront, Fuel, LocateFixed, LoaderCircle, Minus, Plus, Utensils } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { emitTransitActivity } from '@/lib/activityEvent';
import { requestCurrentPosition } from '@/lib/browserGeolocation';
import type { TransitItinerary } from '@/lib/transit/contracts';
import { buildTransitMapModel, buildWalkingEndpointMapModel } from '@/lib/transit/map-model';
import type { PlannerLocation } from '@/lib/transit/share-url';
import type { TransitCmsPointLayer } from '@/lib/transit/points';
import TransitMobileMapMenu, { type TransitMobileMapMenuProps } from './TransitMobileMapMenu';
import {
  EMPTY_TRANSIT_MAP_INSETS, readTransitExplorePoints, TRANSIT_POINT_LAYERS,
  type TransitExploreMapViewProps, type TransitExplorePoint, type TransitMapControls,
  type TransitMapInsets, type TransitMapPosition,
} from './transit-explore-map';

const emptyPoints: TransitExplorePoint[] = [];
type PointLayerStatus = { kind: 'loading' | 'error' } | { kind: 'ready'; points: TransitExplorePoint[] };

function usePointLayer(layer: TransitCmsPointLayer, initiallyEnabled = false) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [status, setStatus] = useState<PointLayerStatus>({ kind: 'loading' });

  useEffect(() => {
    if (!enabled || status.kind !== 'loading') return;

    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/transit/points?layer=${layer}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Harita noktaları alınamadı');
        const points = readTransitExplorePoints(await response.json());
        if (!controller.signal.aborted) setStatus({ kind: 'ready', points });
      } catch {
        if (!controller.signal.aborted) setStatus({ kind: 'error' });
      }
    })();
    return () => controller.abort();
  }, [enabled, layer, status]);

  return {
    layer,
    enabled,
    label: TRANSIT_POINT_LAYERS[layer].label,
    status: status.kind,
    points: enabled && status.kind === 'ready' ? status.points : emptyPoints,
    toggle: () => setEnabled((current) => !current),
    retry: () => setStatus({ kind: 'loading' }),
  };
}

interface TransitExploreMapProps {
  onGoogleReady: () => void;
  google: boolean;
  onGoogleUnavailable: () => void;
  accessToken?: string;
  itinerary: TransitItinerary | null;
  selectedStep: number | null;
  journeyPosition: TransitMapPosition | null;
  mapInsets?: TransitMapInsets;
  mobileMenu: Omit<TransitMobileMapMenuProps, 'showGuides' | 'showToilets' | 'showPharmacies' | 'showRestaurants' | 'showParking' | 'showFuel' | 'showLibrary' | 'onToggleLibrary' | 'showMarket' | 'onToggleMarket' | 'showTaxi' | 'onToggleTaxi' | 'showBread' | 'onToggleBread' | 'showWifi' | 'onToggleWifi' | 'showCargo' | 'onToggleCargo' | 'showAtms' | 'showClinics' | 'onToggleAtms' | 'onToggleClinics' | 'onToggleFuel' | 'onToggleGuides' | 'onToggleToilets' | 'onTogglePharmacies' | 'onToggleRestaurants' | 'onToggleParking' | 'nearbyDisabled' | 'onToggleNearby'> & {
    target: HTMLElement | null;
    onCloseNearby: () => void;
  };
  onSelectDestination: TransitExploreMapViewProps['onSelectDestination'];
  onOpenNearby: TransitExploreMapViewProps['onOpenNearby'];
  nearbyButtonRef: RefObject<HTMLButtonElement | null>;
  pharmacyButtonRef: RefObject<HTMLButtonElement | null>;
  pharmacyPoints: TransitExplorePoint[];
  showPharmacyList: boolean;
  startWithToilets: boolean;
  startWithFuel: boolean;
  initialDirectory?: DirectoryLayer;
  startWithParking: boolean;
  sharedWalkingEndpoints?: { origin: PlannerLocation; destination: PlannerLocation };
  pharmacyFocus: TransitMapPosition | null;
  onTogglePharmacies: () => void;
  onClearPharmacyFocus: () => void;
}

const toolButton = 'grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand-dark-blue shadow-md ring-1 ring-slate-900/10 transition-colors hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:cursor-wait disabled:text-gray-400';

export default function TransitExploreMap({
  google, onGoogleReady, onGoogleUnavailable, accessToken, itinerary, selectedStep, journeyPosition, onSelectDestination, onOpenNearby, nearbyButtonRef,
  mapInsets = EMPTY_TRANSIT_MAP_INSETS, mobileMenu, pharmacyPoints, showPharmacyList, pharmacyFocus,
  pharmacyButtonRef, onTogglePharmacies, onClearPharmacyFocus,
  startWithToilets, startWithFuel, startWithParking, initialDirectory, sharedWalkingEndpoints,
}: TransitExploreMapProps) {
  const guides = usePointLayer('guides');
  const toilets = usePointLayer('toilets', startWithToilets);
  const restaurants = usePointLayer('restaurants');
  const parking = useParkingLayer(startWithParking);
  const fuel = useFuelLayer(startWithFuel);
  const { atms, clinics, cargo, wifi, bread, taxi, market, library } = useDirectoryLayers(initialDirectory);
  const layers = [guides, toilets, parking, fuel, atms, clinics, cargo, wifi, bread, taxi, market, library, restaurants];
  const points = useMemo(() => ({ guides: guides.points, toilets: toilets.points, restaurants: restaurants.points, parking: parking.points, fuel: fuel.points, library: library.points, market: market.points, taxi: taxi.points, bread: bread.points, wifi: wifi.points, cargo: cargo.points, atms: atms.points, clinics: clinics.points, pharmacies: pharmacyPoints }),
    [guides.points, toilets.points, restaurants.points, parking.points, fuel.points, library.points, market.points, taxi.points, bread.points, wifi.points, cargo.points, atms.points, clinics.points, pharmacyPoints]);
  const { origin, destination } = sharedWalkingEndpoints ?? {};
  const model = useMemo(() => {
    if (itinerary) return buildTransitMapModel(itinerary, selectedStep);
    // Keep both endpoints visible while a shared route is loading.
    return origin && destination ? buildWalkingEndpointMapModel(origin, destination) : null;
  }, [itinerary, selectedStep, origin, destination]);
  const [leafletUnavailable, setLeafletUnavailable] = useState(false);
  const [controls, setControls] = useState<TransitMapControls | null>(null);
  const mapOpened = useRef(false);
  const [focusPosition, setFocusPosition] = useState<TransitMapPosition | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const locationRequest = useRef(0);
  const handleLeafletUnavailable = useCallback(() => setLeafletUnavailable(true), []);
  const openNearbyFromPin = useCallback<TransitExploreMapViewProps['onOpenNearby']>((anchor) => {
    locationRequest.current++;
    setLocating(false);
    setLocationMessage('');
    onOpenNearby(anchor);
  }, [onOpenNearby]);
  const cameraInsets = useMemo(() => ({
    ...mapInsets,
    bottom: mapInsets.bottom + 36,
  }), [mapInsets]);
  const currentPosition = journeyPosition ?? focusPosition;
  const view = {
    model, points, onSelectDestination, onOpenNearby: openNearbyFromPin, mapInsets: cameraInsets, currentPosition,
    focusPosition: pharmacyFocus ?? focusPosition, onControlsReady: setControls,
  };
  const loadingLayers = layers.filter(({ enabled, status }) => enabled && status === 'loading');
  const failedLayers = layers.filter(({ enabled, status }) => enabled && status === 'error');
  const overlayStyle = {
    '--transit-map-attribution-bottom': `max(env(safe-area-inset-bottom, 0px), ${mapInsets.bottom}px)`,
    '--transit-map-attribution-left': `max(env(safe-area-inset-left, 0px), ${mapInsets.left}px)`,
  } as CSSProperties;

  useEffect(() => () => { locationRequest.current++; }, []);

  useEffect(() => {
    if (!controls || mapOpened.current) return;
    mapOpened.current = true;
    emitTransitActivity('map_open');
  }, [controls]);

  function locate(showNearby: boolean) {
    if (!navigator.geolocation) {
      setLocationMessage('Tarayıcınız konum paylaşımını desteklemiyor.');
      return;
    }
    const request = ++locationRequest.current;
    setLocating(true);
    setLocationMessage('');
    requestCurrentPosition(
      navigator.geolocation,
      ({ coords: { latitude, longitude, accuracy } }) => {
        onClearPharmacyFocus();
        setFocusPosition({ latitude, longitude, accuracy });
        setLocating(false);
        if (showNearby) onOpenNearby({ latitude, longitude, name: 'Konumum' });
      },
      (error) => {
        setLocating(false);
        setLocationMessage(error.code === 1
          ? 'Konum izni verilmedi. Bir harita pini seçebilir veya konum izni verebilirsiniz.'
          : 'Konumunuz alınamadı. Tekrar deneyebilirsiniz.');
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      () => request === locationRequest.current,
    );
  }

  const layerButtons = (
    <div data-tip="filters" role="group" aria-label="Harita filtreleri" className="pointer-events-auto hidden flex-wrap justify-end gap-1 rounded-2xl bg-white p-1 shadow-md ring-1 ring-slate-900/10 md:flex"
      style={{ maxWidth: `calc(100vw - ${mapInsets.left}px - max(0.75rem, env(safe-area-inset-right)))` }}>
      {[...layers, { layer: 'pharmacies' as const, label: TRANSIT_POINT_LAYERS.pharmacies.label, enabled: showPharmacyList, toggle: onTogglePharmacies }].map(({ layer, label, enabled, toggle }) => (
        <button key={layer} ref={layer === 'pharmacies' ? pharmacyButtonRef : undefined} type="button" aria-pressed={enabled} onClick={toggle}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue ${enabled ? 'bg-blue-50 text-brand-dark-blue' : 'text-gray-600 hover:bg-gray-50'}`}>
          {layer === 'fuel' ? (
            <Fuel aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.fuel.color} />
          ) : layer === 'library' ? (
            <LibraryBig aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.library.color} />
          ) : layer === 'market' ? (
            <ShoppingBasket aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.market.color} />
          ) : layer === 'taxi' ? (
            <CarTaxiFront aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.taxi.color} />
          ) : layer === 'bread' ? (
            <Wheat aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.bread.color} />
          ) : layer === 'wifi' ? (
            <Wifi aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.wifi.color} />
          ) : layer === 'cargo' ? (
            <Package aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.cargo.color} />
          ) : layer === 'atms' ? (
            <Banknote aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.atms.color} />
          ) : layer === 'clinics' ? (
            <Stethoscope aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.clinics.color} />
          ) : layer === 'restaurants' ? (
            <Utensils aria-hidden="true" className="size-4 shrink-0" color={TRANSIT_POINT_LAYERS.restaurants.color} />
          ) : (
            <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: TRANSIT_POINT_LAYERS[layer].color, opacity: enabled ? 1 : 0.35 }} />
          )}
          {label}
        </button>
      ))}
    </div>
  );
  const { target: mobileMenuTarget, onCloseNearby, ...mobileMenuProps } = mobileMenu;

  return (
    <section aria-label="İstanbul keşif ve rota haritası" className="absolute inset-0 isolate overflow-hidden bg-slate-100" style={overlayStyle}>
      {mobileMenuTarget && createPortal(
        <TransitMobileMapMenu
          {...mobileMenuProps}
          showGuides={guides.enabled}
          showToilets={toilets.enabled}
          showPharmacies={showPharmacyList}
          showRestaurants={restaurants.enabled}
          showParking={parking.enabled}
          showFuel={fuel.enabled}
          onToggleFuel={fuel.toggle}
          showCargo={cargo.enabled}
          showWifi={wifi.enabled}
          showBread={bread.enabled}
          showTaxi={taxi.enabled}
          showMarket={market.enabled}
          showLibrary={library.enabled}
          onToggleCargo={cargo.toggle}
          onToggleWifi={wifi.toggle}
          onToggleBread={bread.toggle}
          onToggleTaxi={taxi.toggle}
          onToggleMarket={market.toggle}
          onToggleLibrary={library.toggle}
          showAtms={atms.enabled}
          showClinics={clinics.enabled}
          onToggleAtms={atms.toggle}
          onToggleClinics={clinics.toggle}
          onToggleGuides={guides.toggle}
          onToggleToilets={toilets.toggle}
          onTogglePharmacies={onTogglePharmacies}
          onToggleRestaurants={restaurants.toggle}
          onToggleParking={parking.toggle}
          nearbyDisabled={!controls || locating}
          onToggleNearby={() => mobileMenuProps.showNearby ? onCloseNearby() : locate(true)}
        />,
        mobileMenuTarget,
      )}
      {leafletUnavailable ? (
        <p role="status" className="grid h-full place-items-center p-4 text-center text-sm text-gray-600">
          Harita yüklenemedi. Başlangıç ve hedef aramasıyla rota hesaplayabilirsiniz.
        </p>
      ) : (
        <div className="absolute inset-0 isolate">
          <DirectionsMap {...view} accessToken={accessToken} google={google} onGoogleReady={onGoogleReady} onGoogleUnavailable={onGoogleUnavailable}
            googleGeometry={itinerary?.metadata.dataVersion.startsWith('google-') ?? false} onUnavailable={handleLeafletUnavailable} />
        </div>
      )}
      {leafletUnavailable && (
        <div className="absolute top-3 right-3 z-10">{layerButtons}</div>
      )}
      {!leafletUnavailable && (
        <>
          <div className="pointer-events-none absolute right-[max(0.75rem,env(safe-area-inset-right))] z-10 grid max-w-[calc(100%-1.5rem)] justify-items-end gap-1.5"
            style={{ top: `max(calc(env(safe-area-inset-top, 0px) + 0.75rem), ${mapInsets.top + 8}px)` }}>
            {layerButtons}
            {loadingLayers.length > 0 && <p role="status" className="rounded-lg bg-white/95 px-2 py-1 text-xs text-gray-600 shadow-sm">Harita noktaları yükleniyor…</p>}
            {failedLayers.map(({ layer, label, retry }) => (
              <p key={layer} role="status" className="pointer-events-auto flex flex-wrap items-center gap-x-2 rounded-lg bg-white/95 px-2 text-xs text-gray-700 shadow-sm">
                {label} noktaları yüklenemedi.
                <button type="button" aria-label={`${label} noktalarını tekrar yükle`} className="min-h-8 font-semibold underline underline-offset-2" onClick={retry}>Tekrar dene</button>
              </p>
            ))}
          </div>

          <div className="absolute right-[max(0.75rem,env(safe-area-inset-right))] z-10 grid justify-items-end gap-2"
            style={{ bottom: `max(calc(env(safe-area-inset-bottom, 0px) + 2rem), ${mapInsets.bottom + 30}px)` }}>
            <div role="status" className={locationMessage || locating ? 'max-w-56 rounded-xl bg-white px-3 py-2 text-xs text-gray-700 shadow-md' : 'sr-only'}>
              {locationMessage || (locating ? 'Konumunuz alınıyor…' : currentPosition ? 'Konumunuz haritada gösteriliyor.' : '')}
            </div>
            <button ref={nearbyButtonRef} type="button" title="Konumunuzun yakınındaki seferleri göster"
              disabled={!controls || locating} onClick={() => locate(true)}
              className="hidden min-h-10 items-center gap-1.5 rounded-xl bg-white px-2.5 text-xs font-bold text-brand-dark-blue shadow-md ring-1 ring-slate-900/10 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue disabled:text-gray-400 md:inline-flex">
              <BusFront aria-hidden="true" className="size-4" /> Yakındaki seferler
            </button>
            <div role="group" aria-label="Harita kontrolleri" className="flex items-end gap-1.5 md:flex-col">
              <button type="button" aria-label="Konumumu göster" title="Konumumu göster" aria-busy={locating}
                disabled={!controls || locating} onClick={() => locate(false)} className={toolButton}>
                {locating ? <LoaderCircle aria-hidden className="size-[18px] motion-safe:animate-spin" /> : <LocateFixed aria-hidden className="size-[18px]" />}
              </button>
              <button type="button" aria-label="Yakınlaştır" title="Yakınlaştır" disabled={!controls} onClick={() => controls?.zoomIn()} className={toolButton}>
                <Plus aria-hidden className="size-[18px]" />
              </button>
              <button type="button" aria-label="Uzaklaştır" title="Uzaklaştır" disabled={!controls} onClick={() => controls?.zoomOut()} className={toolButton}>
                <Minus aria-hidden className="size-[18px]" />
              </button>
            </div>
          </div>
          {model?.hasApproximateGeometry && (
            <p className="pointer-events-none absolute z-10 flex max-w-[min(12rem,calc(100%-10rem))] items-center gap-1.5 rounded-md bg-white/95 px-2 py-1 text-[11px] text-gray-700 shadow-sm md:max-w-none"
              style={{ left: `max(calc(env(safe-area-inset-left, 0px) + 0.75rem), ${mapInsets.left + 8}px)`, bottom: `max(calc(env(safe-area-inset-bottom, 0px) + 2rem), ${mapInsets.bottom + 30}px)` }}>
              <span aria-hidden="true" className="w-4 shrink-0 border-t-2 border-dashed border-gray-600" />
              Kesik çizgi: Yaklaşık güzergâh
            </p>
          )}
        </>
      )}
    </section>
  );
}
