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
