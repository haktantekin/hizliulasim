import { useRef, type ReactNode, type RefObject } from 'react';
import { Check, SlidersHorizontal, X } from 'lucide-react';
import { facilities, initialFilters, layers, toggleFilter, type Layer, type Filters } from './layers';

const groups: [string, Layer[]][] = [
  ['Ulaşım', ['bus', 'stations', 'taxi', 'parking', 'fuel']],
  ['Keşfet', ['guides', 'shopping', 'parks', 'cultural', 'hospitals', 'education', 'other']],
  ['Yeme, içme ve çalışma', ['restaurants', 'dining', 'cafes', 'work', 'library']],
  ['Şehir hizmetleri', ['pharmacies', 'clinics', 'toilets', 'wifi', 'atms', 'market', 'bread', 'cargo']],
  ['Harita yazıları', ['streets', 'districts']],
];
type Props = {
  value: Filters;
  change: (next: Filters) => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  onOpen?: () => void;
  modules?: (close: () => void) => ReactNode;
  venueOptions?: ReactNode;
  supported?: Layer[];
  extraCount?: number;
  resetExtra?: (defaults: boolean) => void;
};
export default function MapFilters({ value, change, triggerRef, onOpen, modules, venueOptions, supported, extraCount = 0, resetExtra }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { visible, features } = value;
  const button = (key: string, label: string, checked: boolean, action: () => void) => (
    <button type="button" aria-pressed={checked} key={key} onClick={action}>
      <i aria-hidden="true">{checked && <Check size={14} strokeWidth={3} />}</i>
      {label}
    </button>
  );
  return (
    <>
      <button
        type="button"
        className="hu22-layer-open hu22-surface"
        aria-haspopup="dialog"
        aria-label="Harita filtreleri"
        ref={triggerRef}
        data-tip={modules ? 'filters' : undefined}
        onClick={() => {
          dialog.current?.showModal();
          onOpen?.();
        }}
      >
        <SlidersHorizontal size={18} />
        <span>Filtreler</span>
        <b>{visible.length + extraCount}</b>
      </button>
      <dialog
        ref={dialog}
        className="hu22-filters"
        aria-labelledby="hu22-layers-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <header>
            <h2 id="hu22-layers-title">Harita filtreleri</h2>
            <button type="button" aria-label="Filtreleri kapat" onClick={() => dialog.current?.close()}>
              <X size={20} />
            </button>
          </header>
          <div className="hu22-layer-body">
            {modules?.(() => dialog.current?.close())}
            {groups.map(
              ([title, items]) =>
                (!supported || items.some((k) => supported.includes(k))) && (
                  <fieldset key={title}>
                    <legend>{title}</legend>
                    <div>
                      {items
                        .filter((k) => !supported || supported.includes(k))
                        .map((k) =>
                          button(k, layers[k], visible.includes(k), () => change(toggleFilter(value, k))),
                        )}
                    </div>
                    {items.includes('work') && (visible.includes('work') || visible.includes('cafes')) && (
                      <section>
                        {venueOptions}
                        <strong>Mekân özellikleri</strong>
                        {Object.entries(facilities).map(([k, label]) =>
                          button(k, label, features.includes(k), () =>
                            change({
                              ...value,
                              features: features.includes(k)
                                ? features.filter((f) => f !== k)
                                : [...features, k],
                            }),
                          ),
                        )}
                      </section>
                    )}
                  </fieldset>
                ),
            )}
          </div>
          <footer>
            <button type="button" onClick={() => { resetExtra?.(true); change(initialFilters); }}>
              Varsayılan
            </button>
            <button type="button" onClick={() => { resetExtra?.(false); change({ visible: [], features: [] }); }}>
              Temizle
            </button>
            <button type="button" onClick={() => dialog.current?.close()}>
              Haritayı gör ({visible.length + extraCount})
            </button>
          </footer>
        </div>
      </dialog>
    </>
  );
}
