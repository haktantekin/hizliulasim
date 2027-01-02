import { use } from 'react';
import { Accessibility, Baby } from 'lucide-react';
import { isMobility, mobilityLabels } from '@/lib/transit/mobility';
import type { RoutePreference, RouteTravelMode } from '@/lib/transit/contracts';
import type { TransitPilotMode } from '@/lib/transit/pilot-data';
import { getSelectableTravelModes, getTravelModeLabel } from '@/lib/transit/presentation';

interface TransitPlannerOptionsProps {
  preview?: boolean;
  metroNotice?: string;
  travelMode: RouteTravelMode;
  onTravelModeChange: (value: RouteTravelMode) => void;
  preference: RoutePreference;
  onPreferenceChange: (value: RoutePreference) => void;
  pilotModes?: readonly TransitPilotMode[] | Promise<readonly TransitPilotMode[]>;
}

const routePreferences = [
  { value: 'fastest', label: 'En hızlı' },
  { value: 'less-walking', label: 'En az yürüme' },
  { value: 'fewer-transfers', label: 'En az aktarma' },
  { value: 'stroller', label: mobilityLabels.stroller },
  { value: 'wheelchair', label: mobilityLabels.wheelchair },
] as const satisfies ReadonlyArray<{ value: RoutePreference; label: string }>;
const filterLabelClass = 'grid min-w-0 gap-0.5 text-xs font-semibold text-gray-700';
const filterSelectClass = 'min-h-9 w-full min-w-0 cursor-pointer rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-brand-dark-blue focus-visible:outline-2 focus-visible:outline-brand-soft-blue sm:text-sm';

export default function TransitPlannerOptions({
  preview, metroNotice, travelMode, onTravelModeChange, preference, onPreferenceChange, pilotModes,
}: TransitPlannerOptionsProps) {
  const selectableTravelModes = getSelectableTravelModes(pilotModes && 'then' in pilotModes ? use(pilotModes) : pilotModes);
  const travelModes = selectableTravelModes.includes(travelMode) ? selectableTravelModes : [...selectableTravelModes, travelMode];
  const options = routePreferences.filter(({ value }) => travelMode !== 'walking' || value === 'fastest' || isMobility(value));
  const Icon = preference === 'wheelchair' ? Accessibility : Baby;

  return (
    <div data-tip="options" className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:grid-cols-[minmax(0,4fr)_minmax(0,5fr)]">
      {preview ? (
        <>
          <OptionList title="Ulaşım türü" choices={travelModes.map(getTravelModeLabel)} selected={getTravelModeLabel(travelMode)} />
          <OptionList title="Rota tercihi" choices={options.map(item => item.label)}
            selected={options.find(item => item.value === preference)?.label} />
        </>
      ) : (
        <>
          <label className={filterLabelClass}>
            Ulaşım türü
            <select
              value={travelMode}
              onChange={(event) => onTravelModeChange(event.currentTarget.value as RouteTravelMode)}
              className={filterSelectClass}
            >
              {travelModes.map((value) => <option key={value} value={value}>{getTravelModeLabel(value)}</option>)}
            </select>
          </label>
          <label className={filterLabelClass}>
            Rota tercihi
            <select
              value={preference}
              onChange={(event) => onPreferenceChange(event.currentTarget.value as RoutePreference)}
              className={filterSelectClass}
            >
              {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {isMobility(preference) && (
            <div role="status" className="col-span-2 flex items-start gap-2 rounded-lg bg-brand-light-blue/35 p-2 text-xs leading-relaxed text-brand-dark-blue">
              <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p><strong>{mobilityLabels[preference]} · İstanbul’un 39 ilçesi</strong><br />
                Yürüyüşte kayıtlı merdiven ve yüksek bordürlerden kaçınır, daha az eğimli yolları arar.
                {travelMode !== 'walking' && ' Araç ve asansör uygunluğu bilinmiyor.'}
              </p>
            </div>
          )}
        </>
      )}
      {metroNotice && <p role="status" className="col-span-2 text-xs text-gray-600">{metroNotice}</p>}
    </div>
  );
}

function OptionList({ title, choices, selected }: { title: string; choices: string[]; selected?: string }) {
  return (
    <div className="text-xs font-semibold text-gray-700">
      {title}
      <ul className="mt-1 rounded-xl border border-slate-200 bg-white p-1 text-brand-dark-blue">
        {choices.map(choice => (
          <li key={choice} className={`rounded-lg px-2 py-1 ${choice === selected ? 'bg-orange-50 text-orange-800' : ''}`}>
            {choice}{choice === selected && ' ✓'}
          </li>
        ))}
      </ul>
    </div>
  );
}
