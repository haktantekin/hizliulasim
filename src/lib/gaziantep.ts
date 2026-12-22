export const gaziantepRoot = '/otobus-hatlari/gaziantep';
export function gaziantepPath(code: string) {
  return gaziantepRoot + '/' + encodeURIComponent(code.toLowerCase());
}
export type GaziantepDirection = {
  stops: { name: string; code: string; latitude: number; longitude: number; order: number }[];
  shape: [number, number][];
  week: string[][];
};
export const gaziantepCheck = 'https://www.gaziantep.bel.tr/tr/otobus-tramvay-saatleri';
