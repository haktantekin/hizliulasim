'use client';

import { useCookieConsent } from '@/components/ui/CookieBanner';
import { useAppSelector } from '@/store/hooks';
import { startLineFeed } from '@/app/harita/ortakoy/line-start';
import { startLineFiles } from '@/app/harita/ortakoy/line-files';
import groves from '@/app/harita/ortakoy/groves.json';
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { MapPinned } from 'lucide-react';
import { buildIettMapHref, type IettLineContext } from '@/lib/iett-route-variant-codes';

const compactScreen = () => matchMedia('(pointer:coarse) and (max-width: 700px)').matches;

function loadMapCode() {
  if (document.hidden) return;
  void import('../transit/TransitExploreMap').catch(() => {});
  if (compactScreen()) void import('../transit/MobileServiceMap').catch(() => {});
}

export default function LineMapLink({ lineCode, ...context }: IettLineContext & { lineCode: string }) {
  const consent = useCookieConsent();
  const session = useAppSelector(({ user }) => user.isAuthenticated && !user.isLoading ? user.user : null);
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const element = link.current;
    if (!element || consent !== 'accepted' || !compactScreen() || !('IntersectionObserver' in window)) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType?.endsWith('2g')) return;
    // Share the static map modules across lines. Scrolling past the link,
    // or just visiting a timetable, must not request a route or any GPS.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      if (entry?.isIntersecting && entry.intersectionRatio >= 0.75) {
        timer = setTimeout(() => {
          observer.disconnect();
          loadMapCode();
        }, 400);
      }
    }, { threshold: 0.75 });
    observer.observe(element);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [consent]);

  function startMap() {
    if (consent !== 'accepted' || document.hidden) return;
    // Reserve the first connections for the line and the Next navigation.
    // WebView can queue the feed behind six map chunks on slow links.
    if (session) startLineFeed(session, lineCode);
    startLineFiles('/harita-data/iett/' + groves.iettVersion, lineCode, context.direction);
    setTimeout(loadMapCode, 0);
  }
  return (
    <Link
      ref={link}
      href={buildIettMapHref(lineCode, context)}
      prefetch={false}
      onNavigate={startMap}
      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-soft-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-dark-blue focus-visible:ring-2 focus-visible:ring-brand-soft-blue focus-visible:ring-offset-2"
    >
      <MapPinned aria-hidden="true" className="h-5 w-5" />
      Haritada Gör
    </Link>
  );
}
