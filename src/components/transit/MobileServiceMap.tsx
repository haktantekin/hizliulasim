'use client';

import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { useAppSelector } from '@/store/hooks';
import ServiceMap, { type ServiceEngine } from '@/app/harita/ortakoy/ServiceMap';
import type { InitialService } from '@/lib/maps/iett-link';
import type { Filters } from '@/app/harita/ortakoy/layers';
import { lineEngine } from '@/app/harita/ortakoy/line-engine';
import type { TransitExploreMapViewProps } from './transit-explore-map';
import '@/app/harita/ortakoy/pilot.css';
import './istanbul-directions.css';

const AuthModal = lazy(() => import('@/components/ui/AuthModal'));

type Props = Pick<TransitExploreMapViewProps, 'camera' | 'onControlsReady'> & {
  selection: InitialService;
  tilted: boolean;
  onTilt: (value: boolean) => void;
  filters: Filters;
  close: () => void;
  fallback: () => void;
  onInspect: (action: (() => void) | null) => void;
};

export default function MobileServiceMap({
  selection,
  tilted,
  onTilt,
  filters,
  camera,
  close,
  fallback,
  onInspect,
  onControlsReady,
}: Props) {
  const { isAuthenticated, isLoading } = useAppSelector((s) => s.user);
  const [login, setLogin] = useState(false);
  const [retry, retryAuth] = useState(0);
  const engine = useRef<ServiceEngine | null>(null);
  const map = useRef<ReturnType<typeof lineEngine> | null>(null);
  const initialTilt = useRef(tilted);
  const surface = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = surface.current!;
    try {
      const active = lineEngine(
        node,
        initialTilt.current,
        ([longitude, latitude], zoom) => {
          if (camera) camera.current = { latitude, longitude, zoom, accuracy: 0 };
        },
        fallback,
      );
      engine.current = active.engine;
      map.current = active;
      onInspect(close);
      onControlsReady({ zoomIn: () => active.zoom(0.85), zoomOut: () => active.zoom(-0.85) });
      return () => {
        onControlsReady(null);
        onInspect(null);
        engine.current = null;
        map.current = null;
        active.destroy();
      };
    } catch {
      fallback();
    }
  }, [camera, close, fallback, onInspect, onControlsReady]);
  useLayoutEffect(() => map.current?.tilt(tilted), [tilted]);
  useLayoutEffect(
    () => map.current?.visibility(filters.visible.includes('streets'), filters.visible.includes('districts')),
    [filters],
  );
  const back = () => window.location.assign(selection.href);
  return (
    <div
      className="hu22 hu-directions"
      data-map-engine="istanbul"
      data-line-scene="compact"
      data-inspecting="true"
      data-ready="true"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !login) back();
      }}
    >
      <div className="hu22-map" ref={surface} aria-label="İstanbul ulaşım haritası" />
      <div className="hu-inspect-tools">
        <button type="button" onClick={() => onTilt(!tilted)}>
          {tilted ? '2B' : '3B'}
        </button>
        <button type="button" aria-label="Yakınlaştır" onClick={() => map.current?.zoom(0.85)}>
          <Plus size={18} />
        </button>
        <button type="button" aria-label="Uzaklaştır" onClick={() => map.current?.zoom(-0.85)}>
          <Minus size={18} />
        </button>
      </div>
      <ServiceMap
        selection={selection}
        fromDetail
        engine={engine}
        enabled={isAuthenticated}
        loadingSession={isLoading}
        onLogin={() => setLogin(true)}
        retry={retry}
        close={close}
        back={back}
      />
      <div className="hu22-credits">
        Protomaps ·{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          © OpenStreetMap
        </a>
        {' · '}
        <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener">
          Overture
        </a>{' '}
        · İETT
      </div>
      {login &&
        createPortal(
          <Suspense>
            <AuthModal
              isOpen
              onClose={() => setLogin(false)}
              onSignedIn={() => {
                setLogin(false);
                retryAuth((i) => i + 1);
              }}
            />
          </Suspense>,
          document.body,
        )}
    </div>
  );
}
