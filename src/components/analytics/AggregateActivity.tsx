'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAggregateEnabled } from '@/components/ui/CookieBanner';
import { aggregateDevice, aggregateGroup, createAggregateSample } from '@/lib/aggregateSample';

// Only observe the relevant widget until it resolves. Never read labels, addresses or search text.
function observeWidget(group: string, sample: ReturnType<typeof createAggregateSample>) {
  const stop = group === 'stops';
  if (!stop && group !== 'lines' && group !== 'schedules') return;
  if (!stop && typeof IntersectionObserver === 'undefined') return;
  const selector = stop ? '[data-stop-status]' : '[data-schedule-visible="true"]';
  const intersection = stop ? null : new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting && entry.intersectionRect.height >= Math.min(24, entry.boundingClientRect.height) && entry.intersectionRect.height > 0
      && entry.target.isConnected && entry.target.matches(selector))) {
      sample.action('schedule', performance.now());
      disconnect();
    }
  }, { rootMargin: '0px 0px -64px 0px', threshold: [0, 0.05, 0.25, 0.5, 0.75, 1] });
  function disconnect() {
    mutation.disconnect();
    intersection?.disconnect();
  }
  function refresh() {
    if (stop) {
      const state = document.querySelector(selector)?.getAttribute('data-stop-status');
      sample.stopState(state, performance.now());
      if (state === 'ready' || state === 'error' || state === 'empty') disconnect();
    } else {
      document.querySelectorAll(selector).forEach(element => intersection?.observe(element));
    }
  }
  const mutation = new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes' || Array.from(record.addedNodes)
      .some(node => node instanceof Element && (node.matches(selector) || node.querySelector(selector))))) refresh();
  });
  mutation.observe(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: [stop ? 'data-stop-status' : 'data-schedule-visible'],
  });
  refresh();
  return disconnect;
}

function guideLink(anchor: HTMLAnchorElement) {
  if (!anchor.closest('article.post-detail')) return;
  if (anchor.origin === location.origin && anchor.pathname === '/yol-tarifi') return 'guide_route';
  if (/^(?:www\.)?(?:google\.com|yandex\.com\.tr)$/u.test(anchor.hostname) && anchor.pathname.startsWith('/maps')) return 'guide_map';
}

export default function AggregateActivity() {
  const enabled = useAggregateEnabled();
  const pathname = usePathname();
  useEffect(() => {
    // A district directory and a minibus line share the same dynamic route.
    const district = pathname?.startsWith('/minibus-hatlari/') && !!document.querySelector('[id^="schema-minibus-district-"]');
    const group = aggregateGroup(pathname, district);
    if (!enabled || !group) return;
    let resumed = false;
    let stopObserving: (() => void) | undefined;
    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    let sample: ReturnType<typeof createAggregateSample> | undefined;
    let scrollIntent = false;

    function visible() {
      return document.visibilityState === 'visible' && location.pathname === pathname;
    }

    function finish() {
      if (!sample) return;
      stopObserving?.();
      const totals = sample.finish(performance.now());
      if (!totals) return;
      sample = undefined;
      resumed = true;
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
      else if (visible() && group && !sample) {
        scrollIntent = false;
        sample = createAggregateSample(group, performance.now(), aggregateDevice(window.innerWidth), resumed);
        stopObserving = observeWidget(group, sample);
      }
    }

    function input(event: Event) {
      if (!sample || !visible() || !event.isTrusted || !(event.target instanceof Element)
        || event.target.closest('input, textarea, select, form, [contenteditable], dialog:not(#site-menu-dialog), [data-cookie-notice], [aria-controls="cookie-consent-dialog"]')) return;
      const now = performance.now();
      if (event.type === 'click' || (event instanceof MouseEvent && event.type === 'auxclick' && event.button === 1)) {
        const action = event.target.closest('[data-analytics-action]')?.getAttribute('data-analytics-action');
        if (action === 'guide_route' || action === 'guide_map' || action === 'guide_section') sample.action(action, now);
        const anchor = event.target.closest('a[href]');
        if (anchor instanceof HTMLAnchorElement) {
          sample.action(guideLink(anchor), now);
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
      // Tab selection emits 'schedule' before times exist. Count only visible timetables above.
      if (sample && visible() && event instanceof CustomEvent
        && (event.detail === 'route_search' || event.detail === 'route_result')) {
        sample.action(event.detail, performance.now());
      }
    }

    for (const name of ['click', 'auxclick', 'pointerdown', 'keydown', 'wheel', 'touchmove']) {
      document.addEventListener(name, input, options);
    }
    window.addEventListener('scroll', scroll, { passive: true, signal: listeners.signal });
    window.addEventListener('hizliulasim:activity', action, options);
    window.addEventListener('pagehide', finish, options);
    window.addEventListener('pageshow', visibility, options);
    document.addEventListener('visibilitychange', visibility, options);
    visibility();

    return () => {
      listeners.abort();
      stopObserving?.();
      // A preference change or Strict Mode remount on the same page discards the draft.
      if (location.pathname !== pathname) finish();
    };
  }, [enabled, pathname]);

  return null;
}
