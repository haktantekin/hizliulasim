import { BusFront, Clock3, Footprints, Route, type LucideIcon } from 'lucide-react';
import { useId } from 'react';
import type { RoutePreference, RouteTravelMode } from '@/lib/transit/contracts';
import { formatIstanbulTimeInput, getArrivalTimeInputBounds } from '@/lib/transit/planner-time';
import { getSelectableTravelModes, getTravelModeLabel } from '@/lib/transit/presentation';

interface TransitPlannerOptionsProps {
  travelMode: RouteTravelMode;
  onTravelModeChange: (value: RouteTravelMode) => void;
  preference: RoutePreference;
  onPreferenceChange: (value: RoutePreference) => void;
  arrivalInput: string | null;
  onArrivalInputChange: (value: string | null) => void;
  arrivalClock?: number;
  arrivalError?: string;
}

const travelModeIcons = {
  transit: Route,
  walking: Footprints,
  bus: BusFront,
} as const satisfies Record<ReturnType<typeof getSelectableTravelModes>[number], LucideIcon>;

const routePreferences = [
  { value: 'fastest', label: 'En hızlı' },
  { value: 'less-walking', label: 'En az yürüme' },
  { value: 'fewer-transfers', label: 'En az aktarma' },
] as const satisfies ReadonlyArray<{ value: RoutePreference; label: string }>;

export default function TransitPlannerOptions({
  travelMode, onTravelModeChange, preference, onPreferenceChange, arrivalInput, onArrivalInputChange, arrivalClock, arrivalError,
}: TransitPlannerOptionsProps) {
  const arrivalErrorId = useId();
  const bounds = arrivalClock === undefined ? undefined : getArrivalTimeInputBounds(arrivalClock);

  return (
    <div className="grid min-w-0 gap-1.5">
      <div role="group" aria-label="Ulaşım türü" className="flex flex-wrap gap-2">
        {getSelectableTravelModes().map((value) => {
          const Icon = travelModeIcons[value];
          const selected = travelMode === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected}
              onClick={() => onTravelModeChange(value)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue ${selected
                ? 'border-brand-orange bg-brand-orange text-white'
                : 'border-brand-light-blue bg-white text-brand-dark-blue hover:bg-gray-50'}`}
            >
              <Icon aria-hidden="true" className="size-4" />
              {getTravelModeLabel(value)}
            </button>
          );
        })}
      </div>
      {travelMode !== 'walking' && (
        <div role="group" aria-label="Rota tercihi" className="flex flex-wrap gap-1.5">
          {routePreferences.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={preference === value}
              onClick={() => onPreferenceChange(value)}
              className="min-h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-semibold text-brand-dark-blue transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue aria-pressed:border-brand-soft-blue aria-pressed:bg-brand-light-blue/40 sm:text-sm"
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="grid min-w-0 gap-1.5">
        <label className="flex w-fit max-w-full items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 text-sm font-semibold text-brand-dark-blue focus-within:outline-2 focus-within:outline-brand-soft-blue">
          <Clock3 aria-hidden="true" className="size-4 shrink-0" />
          <span className="sr-only">Rota zamanı</span>
          <select
            value={arrivalInput === null ? 'now' : 'arrive-by'}
            onChange={(event) => onArrivalInputChange(event.target.value === 'now'
              ? null : formatIstanbulTimeInput(Date.now() + 60 * 60_000))}
            className="min-h-9 min-w-0 cursor-pointer bg-white py-1 pr-1 outline-none"
          >
            <option value="now">Şimdi çık</option>
            <option value="arrive-by">Varış saatine göre</option>
          </select>
        </label>
        {arrivalInput !== null && (
          <div className="grid min-w-0 gap-1">
            <label className="grid min-w-0 gap-1 text-xs font-semibold text-gray-700">
              Varış tarihi ve saati (İstanbul)
              <input
                type="datetime-local"
                value={arrivalInput}
                min={bounds?.min}
                max={bounds?.max}
                onChange={(event) => onArrivalInputChange(event.target.value)}
                aria-invalid={Boolean(arrivalError)}
                aria-describedby={arrivalError ? arrivalErrorId : undefined}
                className="w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm text-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
              />
            </label>
            {arrivalError && <p id={arrivalErrorId} role="status" className="text-xs text-red-700">{arrivalError}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
