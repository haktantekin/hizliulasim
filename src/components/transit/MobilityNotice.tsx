import { CircleCheck, CircleHelp, TriangleAlert } from 'lucide-react';
import type { TransitItinerary } from '@/lib/transit/contracts';
import { formatTransitDistance } from '@/lib/transit/distance';
import { mobilityLabels, mobilityLevel, mobilityLevels, sidewalkGaps } from '@/lib/transit/mobility';
import type { WalkWarning } from '@/lib/transit/walk-access';

const styles = {
  verified: 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100',
  partial: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100',
  obstacle: 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100',
};

export function PreviewChoices({ alternatives, selected, onSelect }: {
  alternatives: TransitItinerary[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  if (alternatives.length !== 2 || alternatives.some(item =>
    item.steps.length !== 1 || item.steps[0].kind !== 'walk' || !item.metadata.approximateWalking)) return null;
  const slopes = alternatives.map(({ steps: [s] }) => s.kind === 'walk' ? s.mobility?.steepMeters ?? 0 : 0);
  const compareSlope = slopes[0] < slopes[1];
  const shorter = alternatives[1].steps[0].distanceMeters < alternatives[0].steps[0].distanceMeters;
  return (
    <div role="group" aria-label="Rota önizlemeleri" className="flex gap-1.5">
      {alternatives.map((item, index) => {
        const missing = sidewalkGaps(item).reduce((n, g) => n + g.meters, 0);
        const distance = item.steps.reduce((n, s) => n + s.distanceMeters, 0);
        const label = index === 0 ? (compareSlope ? 'Eğim öncelikli' : 'Daha az belirsiz')
          : shorter ? 'Daha kısa' : 'Diğer rota';
        return (
          <button key={index} type="button" aria-pressed={index === selected}
            onClick={() => onSelect(index)}
            className="min-h-11 flex-1 rounded-lg border border-gray-200 px-1 py-1 text-xs font-semibold text-brand-dark-blue aria-pressed:border-brand-soft-blue aria-pressed:bg-brand-light-blue/40 focus-visible:outline-2">
            {label} · {formatTransitDistance(distance)}
            {compareSlope && <span className={slopes[index] ? 'block text-rose-800 dark:text-rose-200' : 'block'}>
              {slopes[index] ? `${slopes[index]} m dik bölüm` : 'Profilde dik bölüm yok'}
            </span>}
            {missing > 0 && <span className="block text-[11px] font-normal">{missing} m doğrulanamadı</span>}
          </button>
        );
      })}
    </div>
  );
}

export default function MobilityNotice({ itinerary, warnings = [] }: { itinerary: TransitItinerary; warnings?: WalkWarning[] }) {
  const walks = itinerary.steps.flatMap((leg) => (leg.kind === 'walk' && leg.mobility ? [leg] : []));
  const profile = walks[0]?.mobility?.profile;
  const level = mobilityLevel(itinerary, warnings);
  if (level && itinerary.metadata.unverifiedAccess) return (
    <div role="status" data-mobility-level={level} className={`grid gap-1 rounded-xl border p-2.5 text-xs leading-snug ${styles[level]}`}>
      <strong>{mobilityLabels[itinerary.metadata.unverifiedAccess]} · Yalnızca önizleme</strong>
      {level === 'obstacle' ? 'Yürüyüşte engel tespit edildi.' : 'Kaldırım, rampa ve istasyon geçişleri doğrulanamadı.'}
    </div>
  );
  if (!profile || !level) return null;
  const steep = walks.reduce((sum, leg) => sum + leg.mobility!.steepMeters, 0);
  const gaps = walks.reduce((sum, leg) => sum + leg.mobility!.approachMeters, 0);
  const distance = walks.reduce((sum, leg) => sum + leg.distanceMeters, 0);
  const unverified = sidewalkGaps(itinerary).reduce((sum, gap) => sum + gap.meters, 0);
  const gate = walks.some(leg => leg.mobility?.endsBeforeGate);
  const points = walks.flatMap(leg => leg.mobility?.approvedPoints ?? []);
  const Icon = { verified: CircleCheck, partial: CircleHelp, obstacle: TriangleAlert }[level];
  const obstacles = [...new Set(warnings.filter(w => w.kind !== 'sidewalk' && (!steep || w.kind !== 'steep')).map(w => w.title))];
  return (
    <div role="status" data-mobility-level={level} className={`grid gap-1 rounded-xl border p-2.5 text-xs leading-snug ${styles[level]}`}>
      <strong className="flex items-center gap-1.5 text-[13px]">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        {gate && level === 'verified' ? 'Bariyere kadar doğrulanmış rota' : mobilityLevels[level]}
      </strong>
      <span>{mobilityLabels[profile]} · {formatTransitDistance(distance)} yaya yolu</span>
      {gate && <strong>Bariyerin önünde durun. Sonrası doğrulanmadı.</strong>}
      {steep > 0 && <strong>Yaklaşık {steep} m boyunca tahmini eğim %10 veya daha fazla.</strong>}
      {obstacles.length > 0 && <strong>{obstacles.join(' · ')}</strong>}
      {points.length > 0 && (
        <span data-approved-points={points.length} className="wrap-anywhere font-semibold">
          {points.length === 1
            ? points[0].street + ' · Bu noktada ' +
              [points[0].sidewalk === 'present' && 'kaldırım', points[0].ramp === 'present' && 'rampa']
                .filter(Boolean).join(' ve ') + ' olduğu onaylandı.'
            : `${points.length} noktada onaylı yaya bildirimi var.`}
        </span>
      )}
      {unverified > 0 && <span>{unverified >= distance ? 'Yolun tamamında kaldırım bilgisi eksik.' :
        `Soru işaretli bölümlerde ${unverified} m kaldırım bilgisi eksik.`}</span>}
      {unverified > 0 && warnings.some(w => w.gap) && (
        <span>Kaldırım veya rampa bildirmek için haritadaki soru işaretine dokun.</span>
      )}
      {gaps > 0 && <span>Seçilen noktalar ile yaya yolu arasında toplam {gaps} m var.</span>}
      {level !== 'verified' && <span className="font-semibold">Yalnızca önizleme · Adım adım yönlendirme kapalı.</span>}
      {itinerary.metadata.walkOnlyReason && (
        <span>
          {itinerary.metadata.walkOnlyReason === 'unavailable'
            ? 'Toplu taşıma verisi alınamadı. Yalnızca yürüyüş gösteriliyor.'
            : 'Uygun toplu taşıma bağlantısı bulunamadı. Yalnızca yürüyüş gösteriliyor.'}
        </span>
      )}
      {itinerary.steps.some((s) => s.kind === 'ride') && <span>Araç ve asansör uygunluğu bilinmiyor.</span>}
    </div>
  );
}
