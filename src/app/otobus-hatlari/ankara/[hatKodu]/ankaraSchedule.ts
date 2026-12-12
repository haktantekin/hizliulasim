import { egoTimetableUrl, parseEgoDetail, type EgoBusDetail } from '../../../../lib/egoBus.ts';

// Some catalog entries have stops but no departures in any of the three columns.
// Supplement the schedule only when the official page still identifies the same line.
export async function withEgoDepartures(line: EgoBusDetail, request: typeof fetch = fetch): Promise<EgoBusDetail> {
  if (line.departures.some(day => day.length)) return line;
  try {
    const response = await request(egoTimetableUrl(line.code), {
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(3500),
      next: { revalidate: 3600 },
    });
    if (!response.ok) return line;
    const official = parseEgoDetail(await response.text(), line.code);
    const entries = official.departures.flat();
    if (official.name !== line.name || !entries.length
      || !entries.every(entry => /^(?:[01]?\d|2[0-3]):[0-5]\d(?:\s|$)/u.test(entry))) return line;
    return { ...line, departures: official.departures, scheduleNote: official.scheduleNote };
  } catch {
    // Preserve the verified stop list and official source link on network or parsing failure.
    return line;
  }
}
