// One byte budget for packed geometry and recently retired street buffers.
// A retained street has a single owner: either this cache or the live scene.
// Only the latter is drawn. Buildings and trees never keep off-screen VAOs.
export const geometryBudget = 1536 * 1024;

export function recentGeometry<T>(release: (value: T) => void, capacity = geometryBudget) {
  const entries = new Map<string, { value: T; size: number }>();
  let used = 0;

  function take(key: string) {
    const hit = entries.get(key);
    if (!hit) return;
    entries.delete(key);
    used -= hit.size;
    return hit.value;
  }

  function discard(key: string) {
    const value = take(key);
    if (value !== undefined) release(value);
  }

  function put(key: string, value: T, size: number) {
    discard(key);
    if (!size || size > capacity) {
      release(value);
      return;
    }
    for (const old of entries.keys()) {
      if (used + size <= capacity && entries.size < 18) break;
      discard(old);
    }
    entries.set(key, { value, size });
    used += size;
  }

  return {
    has: (key: string) => entries.has(key),
    take,
    put,
    clear() {
      for (const key of entries.keys()) discard(key);
    },
  };
}
