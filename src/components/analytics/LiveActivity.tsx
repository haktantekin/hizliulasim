'use client';

import { useLayoutEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { readActivityConsent, useActivityConsent } from '@/components/ui/CookieBanner';
import { getAnalyticsPublicPath } from '@/app/api/analytics/page-view/path';
import { classifyAnalyticsSource } from '@/app/api/analytics/page-view/source';
import { createActivitySender, createActivitySession } from '@/lib/activityTracker';
import { canReportStatistics } from './trafficCheck';

function startSession() {
  const tab = globalThis.crypto?.randomUUID?.();
  if (!tab) return null;
  const source = classifyAnalyticsSource(location.search, document.referrer, location.hostname);
  return {
    ...createActivitySession(tab, source),
    report: createActivitySender(canReportStatistics),
    persistedConsent: readActivityConsent() === 'accepted',
  };
}

export default function LiveActivity() {
  const consent = useActivityConsent();
  const path = getAnalyticsPublicPath(usePathname());
  const sessionRef = useRef<ReturnType<typeof startSession>>(null);

  useLayoutEffect(() => {
    if (consent !== 'accepted') {
      const previous = sessionRef.current;
      sessionRef.current = null;
      if (previous) void previous.report(previous.forget());
      return;
    }
    if (!path) return;

    const session = sessionRef.current ?? startSession();
    if (!session) return;
    sessionRef.current = session;
    const startPage = (now: number) => session.page(path, now);
    const report = session.report;
    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    let page: ReturnType<typeof session.page> = null;
    let visible = false;
    let timer: number | undefined;
    let lastMotion = -Infinity;
    let isArticle = false;
    let firstReported = false;

    function current() {
      return document.visibilityState === 'visible' && getAnalyticsPublicPath(location.pathname) === path;
    }

    function flush() {
      if (visible && page && current()) {
        isArticle ||= !!document.querySelector('article.post-detail');
        firstReported = true;
        void report(page.batch(performance.now(), isArticle));
      }
    }

    function show() {
      if (visible || !current() || listeners.signal.aborted) return;
      // A different tab may have revoked permission while this document was frozen.
      // Do not wait for the React context to refresh before applying that change.
      if (session?.persistedConsent && readActivityConsent() !== 'accepted') {
        void report(session.forget());
        sessionRef.current = null;
        return;
      }
      const now = performance.now();
      if (page) page.visibility(true, now);
      else page = startPage(now);
      visible = true;
      // A Strict Mode setup immediately followed by cleanup produces no page view.
      queueMicrotask(flush);
      timer = window.setInterval(flush, 10_000);
    }

    function hide() {
      if (!visible || !page) return;
      visible = false;
      window.clearInterval(timer);
      const now = performance.now();
      page.visibility(false, now);
      void report(page.batch(now, isArticle), true);
    }

    function input(event: Event) {
      if (!visible || !page || !event.isTrusted) return;
      const now = performance.now();
      if (event.type === 'pointermove') {
        if (now - lastMotion < 1000) return;
        lastMotion = now;
      }
      if (!current() || !(event.target instanceof Element)
        || event.target.closest('input, textarea, select, form, [contenteditable], dialog')) return;
      page.interact(now);
      if (event.type === 'click' || (event instanceof MouseEvent && event.type === 'auxclick' && event.button === 1)) {
        const anchor = event.target.closest('a[href]');
        if (anchor instanceof HTMLAnchorElement) page.click(anchor.href, location.origin, now);
      }
    }

    function scroll() {
      if (!visible || !page || !current()) return;
      const root = document.scrollingElement;
      if (!root) return;
      const range = root.scrollHeight - root.clientHeight;
      if (range > 0) page.depth(range - root.scrollTop <= 1 ? 100 : root.scrollTop * 100 / range, performance.now());
    }

    function onAction(event: Event) {
      if (visible && page && current() && event instanceof CustomEvent) page.action(event.detail, performance.now());
    }

    for (const type of ['pointerdown', 'pointermove', 'keydown', 'click', 'auxclick']) {
      document.addEventListener(type, input, options);
    }
    window.addEventListener('scroll', scroll, { signal: listeners.signal, passive: true });
    window.addEventListener('hizliulasim:activity', onAction, options);
    window.addEventListener('pagehide', hide, options);
    window.addEventListener('pageshow', show, options);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' ? show() : hide(), options);
    show();

    return () => {
      listeners.abort();
      window.clearInterval(timer);
      if (visible && page && firstReported) {
        if (!getAnalyticsPublicPath(location.pathname)) page.visibility(false, performance.now());
        const last = page.batch(performance.now(), isArticle, true);
        // On opt-out the next layout effect revokes the sender before this can run.
        queueMicrotask(() => { void report(last); });
      }
      visible = false;
    };
  }, [consent, path]);

  return null;
}
