import { isIP } from 'node:net';

// Fixed-width keys sort in network byte order. The URL parser canonicalizes
// compressed and mixed IPv6 forms. Treat mapped IPv4 like the original address.
/** @param {string} address */
export function addressKey(address) {
  if (!address || address.length > 45 || address.includes('%')) return null;
  const family = isIP(address);
  if (family === 4) return address.split('.').map(part => Number(part).toString(16).padStart(2, '0')).join('');
  if (family !== 6) return null;
  const normalized = new URL('http://[' + address + ']/').hostname.slice(1, -1);
  const [left, right = ''] = normalized.split('::');
  const groups = (/** @type {string} */ s) => s ? s.split(':').map(x => x.padStart(4, '0')).join('') : '';
  const tail = groups(right);
  const key = groups(left).padEnd(32 - tail.length, '0') + tail;
  return key.startsWith('00000000000000000000ffff') ? key.slice(24) : key;
}

/** @param {string} key @param {{ ipv4: string[], ipv6: string[] }} ranges */
export function inRanges(key, ranges) {
  const list = key.length === 8 ? ranges.ipv4 : ranges.ipv6;
  let low = 0;
  let high = list.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const range = list[mid];
    if (key < range.slice(0, key.length)) high = mid - 1;
    else if (key > range.slice(key.length)) low = mid + 1;
    else return true;
  }
  return false;
}
