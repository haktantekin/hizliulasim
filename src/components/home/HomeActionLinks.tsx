import Link from 'next/link';
import { Accessibility, BookOpenText, Bus, BusFront, Calculator, Cross, Mail, MapPin, Navigation, ParkingCircle, Ship, Toilet, TrainFront, Zap } from 'lucide-react';

import {
  homeAccessibilityItems,
  homeGuideItems,
  homeServiceItems,
  type HomeActionIconKey,
} from '@/lib/homeActionLinks';

const icons: Record<HomeActionIconKey, typeof BookOpenText> = {
  guide: BookOpenText,
  bus: Bus,
  minibus: BusFront,
  ship: Ship,
  train: TrainFront,
  parking: ParkingCircle,
  charging: Zap,
  navigation: Navigation,
  calculator: Calculator,
  toilets: Toilet,
  pharmacy: Cross,
  mail: Mail,
  pin: MapPin,
  accessibility: Accessibility,
};

const groups = {
  guide: { label: 'Ulaşım rehberi bağlantıları', items: homeGuideItems },
  services: { label: 'Günlük ulaşım araçları', items: homeServiceItems },
  accessibility: { label: 'Engelsiz Erişim', items: homeAccessibilityItems },
};

export default function HomeActionLinks({ group }: { group: keyof typeof groups }) {
  const { items, label } = groups[group];

  return (
    <nav aria-label={label}>
      <div className={`grid grid-cols-2 gap-3 ${group === 'accessibility' ? 'sm:grid-cols-3' : ''} ${group === 'guide' ? '[&>a:last-child:nth-child(odd)]:col-span-full' : ''}`}>
        {items.map((item) => {
          const Icon = icons[item.icon];
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={item.href === '/yol-tarifi' ? false : undefined}
              className={`flex items-center gap-2 rounded-xl bg-gradient-to-r ${item.gradient} px-3 py-4 text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue sm:gap-3 sm:px-4`}
            >
              <Icon aria-hidden className="h-7 w-7 flex-none" />
              <span className="min-w-0 text-sm font-bold wrap-break-word">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
