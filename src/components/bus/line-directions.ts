import type { IETTDurakDetay } from '../../types/iett.ts';

// A partial sequence or a mix of branches cannot safely drive a stop selector.
export function lineDirections(code: string, stops: readonly IETTDurakDetay[]) {
  return (['D', 'G'] as const).flatMap(direction => {
    const ordered = stops.filter(s => s.YON === direction).sort((a, b) => a.SIRANO - b.SIRANO);
    const terminal = ordered.at(-1)?.YON_ADI.trim();
    if (!terminal || ordered.length < 2 || ordered.some((s, i) => s.HATKODU !== code
      || s.SIRANO !== i + 1 || s.YON_ADI.trim() !== terminal)) return [];
    return [{ direction, terminal, stops: ordered }];
  });
}

export type LineDirection = ReturnType<typeof lineDirections>[number];
