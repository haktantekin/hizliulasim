import { hasSeen, remember } from '../../lib/screenTips.ts';

const positionKey = 'hu_assistant_position_v1';
type Position = { x: number; y: number };
const fraction = (n: number) => Math.min(1, Math.max(0, n));

export function readPosition(value: string | null): Position | null {
  if (!value) return null;
  try {
    const point = JSON.parse(value);
    const valid = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1;
    if (valid(point?.x) && valid(point?.y)) return { x: point.x, y: point.y };
  } catch {
    /* Ignore invalid preferences. */
  }
  return null;
}

export function dragPosition(
  start: Position,
  delta: Position,
  travel: Position,
  dragging: boolean,
): Position | null {
  // Small movements are normal during a tap. Once dragging, returning to
  // the starting point must still count as a drag.
  if (!dragging && Math.hypot(delta.x, delta.y) < 7) return null;
  return {
    x: fraction((start.x + delta.x) / Math.max(1, travel.x)),
    y: fraction((start.y + delta.y) / Math.max(1, travel.y)),
  };
}

// The launcher is hidden while the menu, an introductory tour or a dialog is open.
// Wait for it to be visible before spending the one-time hint.
function dragHint(button: HTMLButtonElement) {
  const key = 'assistant_drag';
  if (hasSeen(key)) return;
  let timer = 0;
  const observer = new ResizeObserver(schedule);
  function dismiss() {
    window.clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener('visibilitychange', schedule);
    button.removeAttribute('aria-describedby');
  }
  function visible() {
    return !document.hidden && !!button.offsetWidth && getComputedStyle(button).touchAction === 'none';
  }
  function schedule() {
    window.clearTimeout(timer);
    if (button.hasAttribute('aria-describedby')) {
      dismiss();
      return;
    }
    if (!visible()) return;
    timer = window.setTimeout(() => {
      if (!visible()) return;
      if (hasSeen(key)) return dismiss();
      button.setAttribute('aria-describedby', 'assistant-drag-tip');
      remember(key);
      timer = window.setTimeout(dismiss, 4000);
    }, 800);
  }
  observer.observe(button);
  document.addEventListener('visibilitychange', schedule);
  return dismiss;
}

export function enableMobileDrag(button: HTMLButtonElement) {
  let saved: Position | null = null;
  try {
    saved = readPosition(window.localStorage.getItem(positionKey));
  } catch {
    /* Storage can be blocked in a private browser. */
  }

  function show(position: Position | null) {
    // Only mobile CSS uses these values. CSS also handles rotation and safe areas.
    button.style.setProperty('--assistant-x', position ? String(position.x) : '');
    button.style.setProperty('--assistant-y', position ? String(position.y) : '');
  }
  show(saved);
  const dismissHint = saved ? undefined : dragHint(button);
  let gesture: { id: number; origin: Position; start: Position; travel: Position; moved: Position | null } | null =
    null;
  let ignoreClick = false;

  function down(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    ignoreClick = false;
    if (getComputedStyle(button).touchAction !== 'none') return;
    dismissHint?.();
    const rect = button.getBoundingClientRect();
    button.setPointerCapture(event.pointerId);
    gesture = {
      id: event.pointerId,
      origin: { x: event.clientX, y: event.clientY },
      start: { x: rect.left, y: rect.top },
      travel: {
        x: document.documentElement.clientWidth - rect.width,
        y: document.documentElement.clientHeight - rect.height,
      },
      moved: null,
    };
  }
  function move(event: PointerEvent) {
    if (!gesture || gesture.id !== event.pointerId) return;
    const delta = { x: event.clientX - gesture.origin.x, y: event.clientY - gesture.origin.y };
    gesture.moved = dragPosition(gesture.start, delta, gesture.travel, !!gesture.moved);
    if (gesture.moved) show(gesture.moved);
  }
  function up(event: PointerEvent) {
    if (!gesture || gesture.id !== event.pointerId) return;
    move(event);
    const position = gesture.moved;
    gesture = null;
    if (!position) return;
    ignoreClick = true;
    saved = position;
    try {
      window.localStorage.setItem(positionKey, JSON.stringify(position));
    } catch {
      /* Keep the preference in the current layout. */
    }
  }
  function cancel(event: PointerEvent) {
    if (gesture?.id !== event.pointerId) return;
    ignoreClick = !!gesture.moved;
    gesture = null;
    show(saved);
  }
  function click(event: MouseEvent) {
    if (!ignoreClick || event.detail === 0) return;
    ignoreClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  button.addEventListener('pointerdown', down);
  button.addEventListener('pointermove', move);
  button.addEventListener('pointerup', up);
  button.addEventListener('pointercancel', cancel);
  button.addEventListener('lostpointercapture', cancel);
  button.addEventListener('click', click, true);
  return () => {
    dismissHint?.();
    button.removeEventListener('pointerdown', down);
    button.removeEventListener('pointermove', move);
    button.removeEventListener('pointerup', up);
    button.removeEventListener('pointercancel', cancel);
    button.removeEventListener('lostpointercapture', cancel);
    button.removeEventListener('click', click, true);
  };
}
