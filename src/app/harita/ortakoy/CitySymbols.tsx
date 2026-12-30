import {
  Coffee,
  Laptop,
  BookOpen,
  ShoppingBasket,
  Car,
  Wifi,
  Package,
  Landmark,
  Hospital,
  Fuel,
  Utensils,
  Cross,
  ParkingCircle,
  Toilet,
  Croissant,
} from 'lucide-react';
const serviceIcons = {
  cafes: Coffee,
  work: Laptop,
  library: BookOpen,
  market: ShoppingBasket,
  taxi: Car,
  wifi: Wifi,
  cargo: Package,
  atms: Landmark,
  clinics: Hospital,
  fuel: Fuel,
  restaurants: Utensils,
  pharmacies: Cross,
  parking: ParkingCircle,
  toilets: Toilet,
  bread: Croissant,
};
export default function CitySymbols() {
  return (
    <svg className="hu22-symbols" aria-hidden="true" width="0" height="0" focusable="false">
      <defs>
        {Object.entries(serviceIcons).map(([key, Icon]) => (
          <symbol key={key} id={'hu22-symbol-' + key} viewBox="0 0 24 24">
            <Icon size={24} />
          </symbol>
        ))}
        <symbol id="hu22-symbol-bus" viewBox="0 0 24 24">
          <rect x="5" y="3" width="14" height="16" rx="3" />
          <path d="M5 12h14M8 19v2m8-2v2M9 6h6M9 15h.3m5.5 0h.3" />
        </symbol>
        <symbol id="hu22-symbol-station" viewBox="0 0 24 24">
          <rect x="5" y="3" width="14" height="14" rx="4" />
          <path d="M5 11h14M12 4v7M9 17l-4 4m10-4 4 4M8 20h8" />
        </symbol>
        <symbol id="hu22-symbol-place" viewBox="0 0 24 24">
          <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="2.6" />
        </symbol>
        <symbol id="hu22-symbol-park" viewBox="0 0 24 24">
          <path d="M12 2 5 11h3l-4 6h16l-4-6h3ZM12 17v5" />
        </symbol>
      </defs>
    </svg>
  );
}
