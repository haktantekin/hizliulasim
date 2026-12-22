// Shared by the proxy and the document handler. No server imports on the hot path.
export const publicOrigin = 'https://hizliulasim.com';
export const guideRoots = ['ulasim-rehberi', 'saat-bilgileri', 'yuruyus-rotalari', 'ne-kadar-yakar'];
const segment = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const cities = new Set(['istanbul', 'ankara', 'izmir', 'konya', 'gaziantep', 'adana', 'eskisehir']);

export function isAgentPage(path: string): boolean {
  if (!path.startsWith('/') || path.length > 237 || path.includes('.')) return false;
  const [root, first, second, extra] = path.slice(1).split('/');
  if (!first || extra !== undefined) return false;
  if (root === 'rayli-sistemler') return !second && !path.endsWith('/') && /^[A-Z0-9-]{1,20}$/.test(first);
  if (root === 'otobus-hatlari' && second === undefined) {
    return first.length <= 32 && /[0-9]/.test(first) && segment.test(first);
  }
  if (!segment.test(first) || (second !== undefined && !segment.test(second))) return false;
  if (root === 'otobus-hatlari') return cities.has(first) && first !== 'istanbul' && Boolean(second);
  if (root === 'minibus-hatlari') return ['ankara', 'izmir', 'istanbul'].includes(first) && Boolean(second);
  return guideRoots.includes(root) && (root !== 'yuruyus-rotalari' || Boolean(second));
}
