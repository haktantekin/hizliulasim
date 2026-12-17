export type EgoDepartureGroup = {
  label: string;
  entries: string[];
  times: string[];
};

// Only explicit EGO origin labels qualify. Never use a route name, row order
// or the first stop to guess which end a departure belongs to.
function departureLabel(note: string) {
  const value = note.toLocaleUpperCase('tr-TR').replace(/\s+/gu, ' ');
  const match = /^([\p{L}\d .()/-]+?)(?:['’ ]N?([DT][AE]N)|([DT][AE]N)) (?:HAREKET|KALKIŞ) SAAT[İI]$/u.exec(value);
  if (!match) return null;
  // Keep the inflected wording if an attached N may be part of the place name.
  if (match[3] && match[1].endsWith('N')) return value;
  return match[1].trim() + ' · Planlı kalkışlar';
}

export function egoDepartureGroups(entries: readonly string[]): EgoDepartureGroup[] {
  const origins = new Map<string, EgoDepartureGroup>();
  const other: EgoDepartureGroup = { label: '', entries: [], times: [] };
  let ambiguous = false;
  for (const entry of entries) {
    const row = /^([01]?\d|2[0-3]):([0-5]\d)(?:\s+(.+))?$/u.exec(entry.trim());
    const note = row?.[3] === '-' ? '' : row?.[3] ?? '';
    const time = row ? row[1].padStart(2, '0') + ':' + row[2] : '';
    const label = note && departureLabel(note);
    if (label) {
      const group: EgoDepartureGroup = origins.get(label) ?? { label, entries: [], times: [] };
      group.entries.push(time);
      group.times.push(time);
      origins.set(label, group);
    } else {
      other.entries.push(entry);
      if (!time || note) ambiguous = true;
      else other.times.push(time);
    }
  }
  if (origins.size && !other.entries.length) return [...origins.values()];
  // A mixed or annotated column cannot safely be summarized as one service.
  // Keep every original entry available, including notes and time ranges.
  if (ambiguous || origins.size) other.times = [];
  if (origins.size) other.label = 'Diğer tarife kayıtları';
  return [...origins.values(), other];
}
