// Resolve after the next paint, never inside the camera's animation callback.
// Cancelling a selection must also release a queued task in a hidden tab.
export function afterPaint(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => { timer = setTimeout(finish, 0); });
    function finish() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    signal.addEventListener('abort', finish, { once: true });
  });
}

// A destination can be abandoned while the road is loading or during the
// flight. Neither case should leave a pending wait or publish obsolete tiles.
export function arrivalGate(signal: AbortSignal) {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  if (signal.aborted) release();
  else signal.addEventListener('abort', release, { once: true });
  return {
    ready,
    arrive() {
      signal.removeEventListener('abort', release);
      release();
    },
  };
}

// Keep fast stop responses off the moving camera's layout path. A second
// tap, a hidden tab or a continuously moving camera cannot strand the poll.
export function waitForStillFrame(signal: AbortSignal, moving: () => boolean) {
  if (signal.aborted || !moving()) return;
  return new Promise<void>((resolve) => {
    const limit = setTimeout(finish, 550);
    let frame = requestAnimationFrame(check);
    let painted: ReturnType<typeof setTimeout> | undefined;
    function check() {
      if (moving()) frame = requestAnimationFrame(check);
      else painted = setTimeout(finish, 0);
    }
    function finish() {
      clearTimeout(limit);
      clearTimeout(painted);
      cancelAnimationFrame(frame);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    signal.addEventListener('abort', finish, { once: true });
  });
}
