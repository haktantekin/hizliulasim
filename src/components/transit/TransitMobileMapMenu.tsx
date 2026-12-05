import { BusFront, Check, Cross, ListChecks, MapPinned, Route, SlidersHorizontal, Toilet, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { offlineTransitRouteUrl } from '@/lib/transit/offline-route';

export interface TransitMobileMapMenuProps {
  showPlanner: boolean;
  onTogglePlanner: () => void;
  showGuides: boolean;
  showToilets: boolean;
  showPharmacies: boolean;
  onToggleGuides: () => void;
  onToggleToilets: () => void;
  onTogglePharmacies: () => void;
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
  active: boolean;
  toggle: () => void;
  disabled?: boolean;
}

const itemClass = 'flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-start text-sm font-semibold text-brand-dark-blue hover:bg-blue-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-soft-blue disabled:opacity-50';

export default function TransitMobileMapMenu({
  showPlanner, onTogglePlanner, showGuides, showToilets, showPharmacies, onToggleGuides, onToggleToilets, onTogglePharmacies, hasOfflineRoute,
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

  const options: MapMenuOption[] = [
    { label: 'Yol Tarifi', icon: Route, active: showPlanner, toggle: onTogglePlanner },
    { label: 'Nasıl Gidilir', icon: MapPinned, active: showGuides, toggle: onToggleGuides },
    { label: 'Tuvaletler', icon: Toilet, active: showToilets, toggle: onToggleToilets },
    { label: 'Nöbetçi Eczaneler', icon: Cross, active: showPharmacies, toggle: onTogglePharmacies },
    { label: 'Yakındaki seferler', icon: BusFront, active: showNearby, toggle: onToggleNearby, disabled: nearbyDisabled && !showNearby },
  ];
  if (hasRouteResult) {
    options.push({ label: 'Rota sonucu', icon: ListChecks, active: showRouteResult, toggle: onToggleRouteResult });
  }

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

      <ul id={menuId} hidden={!open} className="pointer-events-auto absolute top-full right-0 mt-2 max-h-[min(22rem,calc(100dvh-5rem))] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl bg-white p-1 shadow-lg ring-1 ring-slate-900/10">
        {options.map(({ label, icon: Icon, active, toggle, disabled }) => (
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
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="flex-1">{label}</span>
              {active && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-soft-blue" />}
            </button>
          </li>
        ))}
        {hasOfflineRoute && (
          <li className="mt-1 border-t border-slate-100 pt-1">
            <a href={offlineTransitRouteUrl} onClick={closeAndFocusTrigger} className={itemClass}>
              <WifiOff aria-hidden="true" className="size-4 shrink-0" />
              Çevrimdışı rota
            </a>
          </li>
        )}
      </ul>
    </div>
  );
}
