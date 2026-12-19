import { BusFront, Check, Cross, ListChecks, MapPinned, ParkingCircle, Route, SlidersHorizontal, Toilet, Utensils, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { offlineTransitRouteUrl } from '@/lib/transit/offline-route';
import { TRANSIT_POINT_LAYERS } from './transit-explore-map';

export interface TransitMobileMapMenuProps {
  showPlanner: boolean;
  onTogglePlanner: () => void;
  showGuides: boolean;
  showToilets: boolean;
  showPharmacies: boolean;
  showRestaurants: boolean;
  showParking: boolean;
  onToggleGuides: () => void;
  onToggleToilets: () => void;
  onTogglePharmacies: () => void;
  onToggleRestaurants: () => void;
  onToggleParking: () => void;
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
  label: string;
  icon: LucideIcon;
  iconColor?: string;
  active: boolean;
  toggle: () => void;
  disabled?: boolean;
}

const itemClass = 'flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-start text-sm font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-50';

export default function TransitMobileMapMenu({
  showPlanner, onTogglePlanner, showGuides, showToilets, showPharmacies, showRestaurants, showParking,
  onToggleGuides, onToggleToilets, onTogglePharmacies, onToggleRestaurants, onToggleParking, hasOfflineRoute,
  showNearby, nearbyDisabled, onToggleNearby, hasRouteResult, showRouteResult, onToggleRouteResult, triggerRef,
}: TransitMobileMapMenuProps) {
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
    { label: 'Nasıl Gidilir', icon: MapPinned, active: showGuides, toggle: onToggleGuides },
    { label: 'Tuvaletler', icon: Toilet, active: showToilets, toggle: onToggleToilets },
    { label: 'Nöbetçi Eczaneler', icon: Cross, active: showPharmacies, toggle: onTogglePharmacies },
    { label: TRANSIT_POINT_LAYERS.parking.label, icon: ParkingCircle, iconColor: TRANSIT_POINT_LAYERS.parking.color,
      active: showParking, toggle: onToggleParking },
    { label: TRANSIT_POINT_LAYERS.restaurants.label, icon: Utensils, iconColor: TRANSIT_POINT_LAYERS.restaurants.color,
      active: showRestaurants, toggle: onToggleRestaurants },
  ];
  const sections = [
    { id: `${menuId}-modules`, label: 'Modüller', options: modules, showOfflineRoute: hasOfflineRoute },
    { id: `${menuId}-filters`, label: 'Harita filtreleri', options: filters },
  ];

  return (
    <div
      ref={container}
      className="pointer-events-none relative z-20 w-fit shrink-0 md:hidden"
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
        aria-expanded={open}
        title="Harita menüsü"
        onClick={() => setOpen((current) => !current)}
        className="pointer-events-auto grid size-10 place-items-center rounded-xl bg-white text-brand-dark-blue shadow-md ring-1 ring-slate-900/10 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue aria-expanded:bg-blue-50"
      >
        <SlidersHorizontal aria-hidden="true" className="size-5" />
      </button>

      <div id={menuId} hidden={!open} className="pointer-events-auto absolute top-full right-0 mt-2 max-h-[min(30rem,calc(100dvh-5rem))] w-56 max-w-[calc(100vw-1.5rem)] divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-lg ring-1 ring-slate-900/10">
        {sections.map(({ id, label, options, showOfflineRoute }) => (
          <section key={id} aria-labelledby={id} className="p-1">
            <h2 id={id} className="px-2.5 pt-1 pb-0.5 text-xs font-semibold text-slate-600">{label}</h2>
            <ul>
              {options.map(({ label, icon: Icon, iconColor, active, toggle, disabled }) => (
                <li key={label}>
                  <button
                    type="button"
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => {
                      closeAndFocusTrigger();
                      toggle();
                    }}
                    className={`${itemClass} aria-pressed:bg-blue-50`}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" color={iconColor} />
                    <span className="flex-1">{label}</span>
                    {active && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-soft-blue" />}
                  </button>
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
