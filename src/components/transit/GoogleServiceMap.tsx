'use client';

import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { useAppSelector } from '@/store/hooks';
import ServiceMap, { type ServiceEngine } from '@/app/harita/ortakoy/ServiceMap';
import { googleServiceEngine, type GoogleLine } from './google-service-engine';
import '@/app/harita/ortakoy/pilot.css';
import './istanbul-directions.css';

const AuthModal = lazy(() => import('@/components/ui/AuthModal'));

export default function GoogleServiceMap({ map, service }: { map: google.maps.Map; service: GoogleLine }) {
  const { selection, close } = service;
  const { isAuthenticated, isLoading } = useAppSelector(s => s.user);
  const [login, setLogin] = useState(false);
  const [retry, retryAuth] = useState(0);
  const road = useRef<SVGPathElement>(null);
  const engine = useRef<ServiceEngine | null>(null);
  const surface = useRef<HTMLDivElement>(null);

  // Resize the actual map and its pin surface together. Never cover the
  // Google logo or attribution with the stop list or navigation bar.
  useLayoutEffect(() => {
    engine.current = googleServiceEngine(map, road.current!);
    const root = surface.current!;
    const panel = root.querySelector<HTMLElement>('.hu22-itinerary')!;
    const frame = root.parentElement!;
    function size() {
      const side = root.clientWidth > 750 || (root.clientHeight <= 540 && root.clientWidth >= 585);
      frame.style.setProperty('--line-left', (side ? panel.offsetLeft + panel.offsetWidth + 8 : 0) + 'px');
      frame.style.setProperty('--line-bottom', (side
        ? Math.max(0, root.clientHeight - panel.offsetTop - panel.offsetHeight)
        : root.clientHeight - panel.offsetTop + 4) + 'px');
    }
    size();
    const observer = new ResizeObserver(size);
    observer.observe(panel);
    observer.observe(root);
    return () => {
      engine.current = null;
      observer.disconnect();
      frame.style.removeProperty('--line-left');
      frame.style.removeProperty('--line-bottom');
    };
  }, [map]);
  return (
    <div ref={surface} className="hu22 hu-directions hu-google-line" data-inspecting="true"
      onKeyDown={e => { if (e.key === 'Escape' && !login) close(); }}>
      <div className="hu-inspect-tools">
        <button type="button" aria-label="Yakınlaştır" onClick={() => map.setZoom((map.getZoom() ?? 11) + 1)}><Plus size={18} /></button>
        <button type="button" aria-label="Uzaklaştır" onClick={() => map.setZoom((map.getZoom() ?? 11) - 1)}><Minus size={18} /></button>
      </div>
      <svg aria-hidden="true" className="hu-line-path" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g stroke="white" strokeWidth="8"><path ref={road} id="hu-google-line-road" /></g>
        <use href="#hu-google-line-road" stroke="#1561b9" strokeWidth="5" />
      </svg>
      <ServiceMap selection={selection} fromDetail engine={engine} enabled={isAuthenticated}
        loadingSession={isLoading} retry={retry} onLogin={() => setLogin(true)}
        close={close} back={() => window.location.assign(selection.href)} />
      {login && createPortal(
        <Suspense>
          <AuthModal isOpen onClose={() => setLogin(false)}
            onSignedIn={() => { setLogin(false); retryAuth(i => i + 1); }} />
        </Suspense>, document.body)}
    </div>
  );
}
