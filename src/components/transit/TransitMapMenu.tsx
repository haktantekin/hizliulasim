import { Coffee, Laptop, Plug, LibraryBig, ShoppingBasket, CarTaxiFront, Wheat, Wifi, Package, Banknote, Stethoscope, BusFront, Check, Cross, Fuel, ListChecks, MapPinned, ParkingCircle, Route, SlidersHorizontal, Toilet, Utensils, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { offlineTransitRouteUrl } from '@/lib/transit/offline-route';
import { TRANSIT_POINT_LAYERS } from './transit-explore-map';
import { venueCities, venueCityKeys, venueFeatures, type Feature, type VenueCity } from '@/lib/workplaces';

export interface TransitMapMenuProps {
  previewFilters?: boolean;
  showPlanner: boolean;
  onTogglePlanner: () => void;
  showGuides: boolean;
  showToilets: boolean;
  showPharmacies: boolean;
  showRestaurants: boolean;
  showParking: boolean;
  showFuel: boolean;
  showCargo: boolean;
  showWifi: boolean;
  showBread: boolean;
  showTaxi: boolean;
  showMarket: boolean;
  showLibrary: boolean;
  venues: {
    cafes: { enabled: boolean; toggle: () => void };
    work: { enabled: boolean; toggle: () => void };
    city: VenueCity;
    available: Feature[];
    changeCity: (city: VenueCity) => void;
    features: Feature[];
    count: number | null;
    failed: boolean;
    backupDate: string | null;
    retry: () => void;
    toggle: (key: Feature) => void;
  };
  onToggleCargo: () => void;
  onToggleWifi: () => void;
  onToggleBread: () => void;
  onToggleTaxi: () => void;
  onToggleMarket: () => void;
  onToggleLibrary: () => void;
  showAtms: boolean;
  showClinics: boolean;
  onToggleAtms: () => void;
  onToggleClinics: () => void;
  onToggleGuides: () => void;
  onToggleToilets: () => void;
  onTogglePharmacies: () => void;
  onToggleRestaurants: () => void;
  onToggleParking: () => void;
  onToggleFuel: () => void;
  hasOfflineRoute: boolean;
  showNearby: boolean;
  nearbyDisabled: boolean;
  onToggleNearby: () => void;
  hasRouteResult: boolean;
  showRouteResult: boolean;
  onToggleRouteResult: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}

interface MapMenuOption {
  venue?: 'cafes' | 'work';
  label: string;
  icon: LucideIcon;
  iconColor?: string;
  active: boolean;
  toggle: () => void;
  disabled?: boolean;
}

const filterItems = {
  guides: { label: TRANSIT_POINT_LAYERS.guides.label, icon: MapPinned },
  toilets: { label: TRANSIT_POINT_LAYERS.toilets.label, icon: Toilet },
  pharmacies: { label: TRANSIT_POINT_LAYERS.pharmacies.label, icon: Cross },
  cafes: { label: TRANSIT_POINT_LAYERS.cafes.label, icon: Coffee, iconColor: TRANSIT_POINT_LAYERS.cafes.color },
  work: { label: TRANSIT_POINT_LAYERS.work.label, icon: Laptop, iconColor: TRANSIT_POINT_LAYERS.work.color },
  parking: { label: TRANSIT_POINT_LAYERS.parking.label, icon: ParkingCircle, iconColor: TRANSIT_POINT_LAYERS.parking.color },
  fuel: { label: TRANSIT_POINT_LAYERS.fuel.label, icon: Fuel, iconColor: TRANSIT_POINT_LAYERS.fuel.color },
  cargo: { label: TRANSIT_POINT_LAYERS.cargo.label, icon: Package, iconColor: TRANSIT_POINT_LAYERS.cargo.color },
  wifi: { label: TRANSIT_POINT_LAYERS.wifi.label, icon: Wifi, iconColor: TRANSIT_POINT_LAYERS.wifi.color },
  bread: { label: TRANSIT_POINT_LAYERS.bread.label, icon: Wheat, iconColor: TRANSIT_POINT_LAYERS.bread.color },
  taxi: { label: TRANSIT_POINT_LAYERS.taxi.label, icon: CarTaxiFront, iconColor: TRANSIT_POINT_LAYERS.taxi.color },
  market: { label: TRANSIT_POINT_LAYERS.market.label, icon: ShoppingBasket, iconColor: TRANSIT_POINT_LAYERS.market.color },
  library: { label: TRANSIT_POINT_LAYERS.library.label, icon: LibraryBig, iconColor: TRANSIT_POINT_LAYERS.library.color },
  atms: { label: TRANSIT_POINT_LAYERS.atms.label, icon: Banknote, iconColor: TRANSIT_POINT_LAYERS.atms.color },
  clinics: { label: TRANSIT_POINT_LAYERS.clinics.label, icon: Stethoscope, iconColor: TRANSIT_POINT_LAYERS.clinics.color },
  restaurants: { label: TRANSIT_POINT_LAYERS.restaurants.label, icon: Utensils, iconColor: TRANSIT_POINT_LAYERS.restaurants.color },
} as const;

export function MapFiltersPreview() {
  return (
    <div data-tip="filters" className="absolute top-12 right-0 z-20 mt-1 max-h-[calc(100dvh-5rem)] overflow-y-auto w-64 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-white p-1 shadow-lg">
      <p className="px-2.5 pt-1 pb-0.5 text-xs font-semibold text-slate-600">Harita filtreleri</p>
      {Object.values(filterItems).map(item => (
        <div key={item.label} className={itemClass}>
          <item.icon aria-hidden className="size-4" color={'iconColor' in item ? item.iconColor : undefined} />
          {item.label}
        </div>
      ))}
    </div>
  );
}

const itemClass = 'flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-start text-sm font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-50';

export default function TransitMapMenu({
  venues,
  previewFilters, showPlanner, onTogglePlanner, showGuides, showToilets, showPharmacies, showRestaurants, showParking, showFuel,
  showLibrary, onToggleLibrary, showMarket, onToggleMarket, showTaxi, onToggleTaxi, showBread, onToggleBread, showWifi, onToggleWifi, showCargo, onToggleCargo, showAtms, showClinics, onToggleAtms, onToggleClinics,
  onToggleGuides, onToggleToilets, onTogglePharmacies, onToggleRestaurants, onToggleParking, onToggleFuel, hasOfflineRoute,
  showNearby, nearbyDisabled, onToggleNearby, hasRouteResult, showRouteResult, onToggleRouteResult, triggerRef,
}: TransitMapMenuProps) {
  const menuId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    function closeOnOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }

    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
  }, [open]);

  function closeAndFocusTrigger() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  const modules: MapMenuOption[] = [
    { label: 'Yol Tarifi', icon: Route, active: showPlanner, toggle: onTogglePlanner },
    { label: 'Yakındaki seferler', icon: BusFront, active: showNearby, toggle: onToggleNearby, disabled: nearbyDisabled && !showNearby },
  ];
  if (hasRouteResult) {
    modules.push({ label: 'Rota sonucu', icon: ListChecks, active: showRouteResult, toggle: onToggleRouteResult });
  }

  const filters: MapMenuOption[] = [
    { ...filterItems.guides, active: showGuides, toggle: onToggleGuides },
    { ...filterItems.toilets, active: showToilets, toggle: onToggleToilets },
    { ...filterItems.pharmacies, active: showPharmacies, toggle: onTogglePharmacies },
    { ...filterItems.cafes, venue: 'cafes', active: venues.cafes.enabled, toggle: venues.cafes.toggle },
    { ...filterItems.work, venue: 'work', active: venues.work.enabled, toggle: venues.work.toggle },
    { ...filterItems.parking, active: showParking, toggle: onToggleParking },
    { ...filterItems.fuel, active: showFuel, toggle: onToggleFuel },
    { ...filterItems.cargo, active: showCargo, toggle: onToggleCargo },
    { ...filterItems.wifi, active: showWifi, toggle: onToggleWifi },
    { ...filterItems.bread, active: showBread, toggle: onToggleBread },
    { ...filterItems.taxi, active: showTaxi, toggle: onToggleTaxi },
    { ...filterItems.market, active: showMarket, toggle: onToggleMarket },
    { ...filterItems.library, active: showLibrary, toggle: onToggleLibrary },
    { ...filterItems.atms, active: showAtms, toggle: onToggleAtms },
    { ...filterItems.clinics, active: showClinics, toggle: onToggleClinics },
    { ...filterItems.restaurants, active: showRestaurants, toggle: onToggleRestaurants },
  ];
  const sections = [
    { id: `${menuId}-modules`, label: 'Modüller', options: modules, showOfflineRoute: hasOfflineRoute },
    { id: `${menuId}-filters`, label: 'Harita filtreleri', options: filters },
  ];

  return (
    <div
      ref={container}
      className="pointer-events-none relative w-fit"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        closeAndFocusTrigger();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label="Harita menüsü"
        aria-controls={menuId}
        aria-expanded={open || !!previewFilters}
        title="Harita menüsü"
        onClick={() => setOpen((current) => !current)}
        className="pointer-events-auto grid size-10 place-items-center rounded-xl bg-white text-brand-dark-blue shadow-md ring-1 ring-slate-900/10 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue aria-expanded:bg-blue-50"
      >
        <SlidersHorizontal aria-hidden="true" className="size-5" />
      </button>

      <div id={menuId} data-tip="filters" hidden={!open && !previewFilters} className="pointer-events-auto absolute top-full right-0 mt-2 max-h-[min(36rem,calc(100dvh-5rem))] md:max-h-[min(30rem,calc(100dvh-5rem-var(--transit-navigation-offset,0px)-env(safe-area-inset-top)))] w-64 max-w-[calc(100vw-1.5rem)] divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-lg ring-1 ring-slate-900/10">
        {sections.map(({ id, label, options, showOfflineRoute }) => (
          <section key={id} hidden={previewFilters && options === modules} aria-labelledby={id} className={options === modules ? 'p-1 md:hidden' : 'p-1'}>
            <h2 id={id} className="px-2.5 pt-1 pb-0.5 text-xs font-semibold text-slate-600">{label}</h2>
            <ul>
              {options.map(({ label, icon: Icon, iconColor, active, toggle, disabled, venue }) => (
                <li key={label}>
                  <button
                    type="button"
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => {
                      if (!venue) closeAndFocusTrigger();
                      toggle();
                    }}
                    className={`${itemClass} aria-pressed:bg-blue-50`}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" color={iconColor} />
                    <span className="flex-1">{label}</span>
                    {active && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-soft-blue" />}
                  </button>
                  {venue === 'work' && (venues.cafes.enabled || venues.work.enabled) && (
                    <div role="group" aria-label="Mekan özellikleri" className="mx-1 my-1 rounded-xl bg-slate-50 p-2">
                      <select aria-label="Mekan ili" value={venues.city}
                        onChange={event => venues.changeCity(event.target.value as VenueCity)}
                        className="mb-1.5 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-brand-dark-blue">
                        {venueCityKeys.map(city => <option key={city} value={city}>{venueCities[city].label}</option>)}
                      </select>
                      <div role="status" className="mb-1 flex flex-wrap items-center justify-between gap-x-1 text-xs font-medium text-gray-700">
                        {venues.failed ? <>
                          Mekanlar yüklenemedi.
                          <button type="button" className="min-h-10 font-semibold text-brand-dark-blue underline" onClick={venues.retry}>Tekrar dene</button>
                        </> : venues.count === null ? 'Mekanlar yükleniyor…' : `${venueCities[venues.city].label} · ${venues.count.toLocaleString('tr-TR')} mekan`}
                        {venues.backupDate && <span className="w-full text-gray-600">Yedek liste · {venues.backupDate}</span>}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {venues.available.map(key => {
                          const Badge = key === 'wifi' ? Wifi : key === 'power' ? Plug : Laptop;
                          return <button key={key} type="button" aria-pressed={venues.features.includes(key)}
                            onClick={() => venues.toggle(key)}
                            className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-brand-dark-blue [&:last-child:nth-child(odd)]:col-span-2 aria-pressed:border-brand-dark-blue aria-pressed:bg-brand-dark-blue aria-pressed:text-white">
                            <Badge className="size-4" aria-hidden="true" />{venueFeatures[key]}
                          </button>;
                        })}
                      </div>
                      {venues.count === 0 && <p className="mt-1 text-xs text-gray-700">Eşleşme yok. Bir özelliği kapatmayı dene.</p>}
                    </div>
                  )}
                </li>
              ))}
              {showOfflineRoute && (
                <li>
                  <a href={offlineTransitRouteUrl} onClick={closeAndFocusTrigger} className={itemClass}>
                    <WifiOff aria-hidden="true" className="size-4 shrink-0" />
                    Çevrimdışı rota
                  </a>
                </li>
              )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
