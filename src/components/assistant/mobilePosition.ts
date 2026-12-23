// Measure only branches that intersect the strip where the mobile launcher can sit.
// Include painted text and icons, even when they have pointer-events: none.
const controls = [
  'button',
  'summary',
  'input',
  'select',
  'textarea',
  '[role="button"]',
  '[role="tab"]',
  '[contenteditable="true"]',
  '[data-site-bottom-bar]',
  '[data-assistant-clearance]',
  'svg',
  'img',
  'video',
  'iframe',
  '.leaflet-control',
  '.mapboxgl-ctrl',
].join(',');

function placement(button: HTMLButtonElement) {
  // Unlike the visual rect, offsets don't include the previous transform.
  const left = button.offsetLeft;
  const size = button.offsetWidth;
  const bottom = button.offsetTop + size;
  const limit = Math.min(window.innerHeight * 0.4, button.offsetTop - 12);
  const obstacles: DOMRect[] = [];
  const range = document.createRange();
  function visit(el: Element) {
    if (
      el === button ||
      el.matches('script,style,link,noscript,dialog:not([open]),.leaflet-map-pane,.mapboxgl-canvas-container')
    )
      return;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) {
      if (getComputedStyle(el).display !== 'contents') return;
    } else {
      if (
        box.bottom < bottom - size - limit - 6 ||
        box.top > bottom + 6 ||
        box.right < left - 6 ||
        box.left > left + size + 12
      )
        return;
      // Large cards include empty space beside their label. Check their contents instead.
      if (el.matches(controls) || (el.matches('a[href]') && (box.width < 120 || box.height < 50))) {
        obstacles.push(box);
        return;
      }
    }
    for (const child of el.childNodes) {
      if (child instanceof Element) visit(child);
      else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        range.selectNodeContents(child);
        for (const rect of range.getClientRects()) obstacles.push(rect);
      }
    }
  }
  for (const el of document.body.children) visit(el);
  return choosePosition({ left, size, bottom, limit, rightSide: left > window.innerWidth / 2 }, obstacles);
}

type Anchor = { left: number; size: number; bottom: number; limit: number; rightSide: boolean };
type Obstacle = Pick<DOMRect, 'top' | 'right' | 'bottom' | 'left'>;
export function choosePosition({ left, size, bottom, limit, rightSide }: Anchor, obstacles: Obstacle[]) {
  obstacles.sort((a, b) => b.bottom - a.bottom);
  function fit(x: number, width: number, gap: number) {
    let y = bottom;
    for (const r of obstacles) {
      if (r.bottom <= y - width - gap) break;
      if (r.left < x + width + gap && r.right > x - gap && r.top < y + gap) y = Math.floor(r.top - gap);
    }
    return bottom - y <= limit ? bottom - y : null;
  }
  const lift = fit(left, size, 6);
  if (lift === 0) return { lift, compact: false };
  // On dense timetables a 44px touch target can still fit in the right margin.
  if (rightSide) {
    const compactLift = fit(left + size * 0.1 + 9, size * 0.9, 3);
    if (compactLift !== null && (lift === null || compactLift + size < lift))
      return { lift: compactLift, compact: true };
  }
  return lift === null ? null : { lift, compact: false };
}

export function observeMobilePosition(button: HTMLButtonElement) {
  const media = window.matchMedia('(max-width: 640px)');
  let dispose: (() => void) | undefined;
  function start() {
    dispose?.();
    if (!media.matches) return;
    let frame = 0;
    let idle = 0;

    const viewport = window.visualViewport;
    function measure() {
      frame = 0;
      if (idle || !button.isConnected) return;
      if (!button.offsetWidth) return;
      const next = viewport && viewport.height < window.innerHeight * 0.75 ? null : placement(button);
      if (next) {
        button.style.setProperty('--assistant-lift', next.lift + 'px');
        button.toggleAttribute('data-compact', next.compact);
      }
      button.toggleAttribute('data-obscured', next === null);
    }
    function schedule() {
      if (!frame && !idle) frame = requestAnimationFrame(measure);
    }
    function scroll() {
      if (!idle) button.setAttribute('data-obscured', '');
      clearTimeout(idle);
      idle = window.setTimeout(() => {
        idle = 0;
        schedule();
      }, 125);
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    resize.observe(button);
    const content = document.querySelector('[data-site-content]');
    const updates = new MutationObserver(schedule);
    if (content) {
      resize.observe(content);
      updates.observe(content, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-expanded', 'hidden', 'data-mobile-hidden'],
      });
    }
    window.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    document.addEventListener('scroll', scroll, { capture: true, passive: true });
    document.addEventListener('toggle', schedule, true);
    schedule();
    dispose = () => {
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      resize.disconnect();
      updates.disconnect();
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('toggle', schedule, true);
      button.removeAttribute('data-obscured');
      button.removeAttribute('data-compact');
      button.style.removeProperty('--assistant-lift');
    };
  }
  start();
  media.addEventListener('change', start);
  return () => {
    media.removeEventListener('change', start);
    dispose?.();
  };
}
