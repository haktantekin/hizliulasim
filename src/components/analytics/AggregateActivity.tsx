'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useAggregateEnabled } from '@/components/ui/CookieBanner';
import { aggregateGroup, createAggregateSample } from '@/lib/aggregateSample';

export default function AggregateActivity() {
  const enabled = useAggregateEnabled();
  const pathname = usePathname();
  const sent = useRef(false);

  useEffect(() => { sent.current = false; }, [pathname]);

  useEffect(() => {
    const group = aggregateGroup(pathname);
    if (!enabled || !group || sent.current) return;
    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    let sample: ReturnType<typeof createAggregateSample> | undefined;
    let scrollIntent = false;

    function visible() {
      return document.visibilityState === 'visible' && location.pathname === pathname;
    }

    function finish() {
      if (!sample || sent.current) return;
      const totals = sample.finish(performance.now());
      if (!totals) return;
      sent.current = true;
      listeners.abort();
      // Never attach the independent page counter's tab, source or page address.
      // No retry: writing a second time would count the page twice.
      void fetch('/api/analytics/aggregate', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
        keepalive: true, cache: 'no-store', redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(totals),
      }).catch(() => {});
    }

    function visibility() {
      if (document.visibilityState === 'hidden') finish();
      else if (visible() && group && !sample) sample = createAggregateSample(group, performance.now());
    }

    function input(event: Event) {
      if (!sample || !visible() || !event.isTrusted || !(event.target instanceof Element)
        || event.target.closest('input, textarea, select, form, [contenteditable], dialog, [aria-controls="cookie-consent-dialog"]')) return;
      const now = performance.now();
      if (event.type === 'click' || (event instanceof MouseEvent && event.type === 'auxclick' && event.button === 1)) {
        if (event.target.closest('a[href]')) {
          sample.click(now);
          return;
        }
      } else if (event.type !== 'auxclick') {
        scrollIntent = true;
      }
      sample.interact(now);
    }

    function scroll() {
      // Ignore automatic scroll restoration and initial layout changes.
      if (!sample || !scrollIntent || !visible() || document.querySelector('dialog[open]')) return;
      const root = document.scrollingElement;
      if (!root) return;
      const range = root.scrollHeight - root.clientHeight;
      if (range > 0) sample.scroll(range - root.scrollTop <= 1 ? 100 : 100 * root.scrollTop / range, performance.now());
    }

    function action(event: Event) {
      if (sample && visible() && event instanceof CustomEvent && event.detail === 'route_search') {
        sample.route(performance.now());
      }
    }

    for (const name of ['click', 'auxclick', 'pointerdown', 'keydown', 'wheel', 'touchmove']) {
      document.addEventListener(name, input, options);
    }
    window.addEventListener('scroll', scroll, { passive: true, signal: listeners.signal });
    window.addEventListener('hizliulasim:activity', action, options);
    window.addEventListener('pagehide', finish, options);
    document.addEventListener('visibilitychange', visibility, options);
    visibility();

    return () => {
      listeners.abort();
      // A preference change or Strict Mode remount on the same page discards the draft.
      if (location.pathname !== pathname) finish();
    };
  }, [enabled, pathname]);

  return null;
}
