import type { MetroAnnouncement, MetroLine } from '../types/metro.ts';
import { metroAnnouncementText, metroLineCodes } from './transit/alerts.ts';

type LineIdentity = Pick<MetroLine, 'Id' | 'Name'>;

function matchesNamedLines(value: unknown, lines: readonly LineIdentity[]): number[] {
  const codes = new Set(metroLineCodes(metroAnnouncementText(value)));
  return lines.filter(line => codes.has(line.Name)).map(line => line.Id);
}

function announcementLineIds(announcement: MetroAnnouncement, lines: readonly LineIdentity[]): number[] {
  if (typeof announcement.LineId === 'number' && lines.some(line => line.Id === announcement.LineId)) {
    return [announcement.LineId];
  }
  const namedLines = matchesNamedLines(announcement.LineName, lines);
  if (namedLines.length > 0) return namedLines;
  return matchesNamedLines(announcement.Title, lines);
}

export function selectMetroAnnouncements(
  announcements: readonly MetroAnnouncement[], lines: readonly LineIdentity[], scope: number | 'general',
): MetroAnnouncement[] {
  return announcements.filter(announcement => {
    const ids = announcementLineIds(announcement, lines);
    return scope === 'general' ? ids.length === 0 : ids.includes(scope);
  });
}
