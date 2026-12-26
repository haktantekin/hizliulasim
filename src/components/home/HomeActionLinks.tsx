import Link from 'next/link';
import { Fragment } from 'react';
import {
  Accessibility, Activity, BookOpenText, Bus, BusFront, Calculator, ChevronRight, Clock, Footprints,
  Cross, Stethoscope, Banknote, Package, Wifi, Wheat, CarTaxiFront, ShoppingBasket, LibraryBig, Coffee, Laptop, Fuel, Mail, MapPinHouse, Navigation, ParkingCircle, Ship, SquareParking, Toilet, TrainFront,
  UtensilsCrossed, Zap, type LucideIcon,
} from 'lucide-react';

import {
  homeLineItems,
  homeAccessibilityItems,
  homeGuideItems,
  homeServiceItems,
  homeContact,
  visibleToolCount,
  type HomeActionItem,
  type HomeActionIconKey,
} from '@/lib/homeActionLinks';
import MoreHomeActions from './MoreHomeActions';

const icons = {
  clock: { Icon: Clock, color: 'bg-sky-50 text-sky-700' },
  walking: { Icon: Footprints, color: 'bg-emerald-50 text-emerald-700' },
  map: { Icon: BookOpenText, color: 'bg-violet-50 text-violet-600' },
  bus: { Icon: Bus, color: 'bg-blue-50 text-blue-600' },
  minibus: { Icon: BusFront, color: 'bg-cyan-50 text-cyan-700' },
  ship: { Icon: Ship, color: 'bg-sky-50 text-sky-600' },
  train: { Icon: TrainFront, color: 'bg-indigo-50 text-indigo-600' },
  parking: { Icon: ParkingCircle, color: 'bg-blue-50 text-blue-600' },
  charging: { Icon: Zap, color: 'bg-emerald-50 text-emerald-700' },
  restaurants: { Icon: UtensilsCrossed, color: 'bg-amber-50 text-amber-700' },
  navigation: { Icon: Navigation, color: 'bg-orange-50 text-orange-600' },
  calculator: { Icon: Calculator, color: 'bg-emerald-50 text-emerald-700' },
  status: { Icon: Activity, color: 'bg-rose-50 text-rose-600' },
  toilets: { Icon: Toilet, color: 'bg-cyan-50 text-cyan-700' },
  cargo: { Icon: Package, color: 'bg-violet-50 text-violet-700' },
  wifi: { Icon: Wifi, color: 'bg-cyan-50 text-cyan-700' },
  bread: { Icon: Wheat, color: 'bg-amber-50 text-amber-700' },
  taxi: { Icon: CarTaxiFront, color: 'bg-yellow-50 text-yellow-700' },
  market: { Icon: ShoppingBasket, color: 'bg-lime-50 text-lime-700' },
  library: { Icon: LibraryBig, color: 'bg-indigo-50 text-indigo-700' },
  cafes: { Icon: Coffee, color: 'bg-amber-50 text-amber-800' },
  work: { Icon: Laptop, color: 'bg-indigo-50 text-indigo-700' },
  atm: { Icon: Banknote, color: 'bg-emerald-50 text-emerald-700' },
  clinic: { Icon: Stethoscope, color: 'bg-teal-50 text-teal-700' },
  pharmacy: { Icon: Cross, color: 'bg-red-50 text-red-600' },
  mail: { Icon: Mail, color: 'bg-slate-100 text-slate-600' },
  fuel: { Icon: Fuel, color: 'bg-orange-50 text-orange-600' },
  accessiblePlace: { Icon: MapPinHouse, color: 'bg-violet-50 text-violet-600' },
  accessibleParking: { Icon: SquareParking, color: 'bg-violet-50 text-violet-600' },
  accessibility: { Icon: Accessibility, color: 'bg-violet-50 text-violet-600' },
} satisfies Record<HomeActionIconKey, { Icon: LucideIcon; color: string }>;

function ActionGroup({ items, next = [] }: { items: readonly HomeActionItem[]; next?: readonly HomeActionItem[] }) {
  // Keep the link order while placing each divider between complete mobile rows.
  const mobileBreak = items.length - items.length % 2;
  const desktopBreak = items.length;
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3">
      {[...items, ...next].map(({ href, icon, label }, index) => {
        const { Icon, color } = icons[icon];
        return (
          <Fragment key={href}>
            {next.length > 1 && index === mobileBreak && <hr className="col-span-full my-1 border-slate-200 md:hidden" />}
            {next.length > 0 && index === desktopBreak && <hr className="col-span-full hidden border-slate-200 md:block" />}
            <Link
              href={href}
              prefetch={href === '/yol-tarifi' ? false : undefined}
              className="group flex min-h-16 scroll-mt-16 items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 text-brand-dark-blue shadow-xs transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:ring-2 focus-visible:ring-brand-dark-blue focus-visible:ring-offset-2 active:bg-blue-50 sm:gap-3 sm:px-4 sm:py-3"
            >
              <span className={`grid size-8 shrink-0 place-items-center rounded-lg sm:size-10 sm:rounded-xl ${color}`}>
                <Icon aria-hidden className="size-5 sm:size-6" />
              </span>
              <span className="min-w-0 flex-1 text-sm leading-tight font-semibold wrap-break-word max-[360px]:text-[13px] sm:text-[15px]">{label}</span>
              <ChevronRight aria-hidden className="hidden size-4 shrink-0 text-slate-400 group-hover:text-brand-soft-blue sm:block" />
            </Link>
          </Fragment>
        );
      })}
    </div>
  );
}

export default function HomeActionLinks() {
  return (
    <nav aria-labelledby="home-transport-tools">
      <ActionGroup items={homeLineItems} next={homeServiceItems.slice(0, visibleToolCount)} />
      <MoreHomeActions>
        <ActionGroup items={homeServiceItems.slice(visibleToolCount)} next={homeGuideItems} />
        <hr className="my-3 border-slate-200" />
        <ActionGroup items={homeAccessibilityItems} next={[homeContact]} />
      </MoreHomeActions>
    </nav>
  );
}
