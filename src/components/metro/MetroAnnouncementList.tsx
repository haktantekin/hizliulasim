import { AlertTriangle } from 'lucide-react';
import { metroAnnouncementText } from '@/lib/transit/alerts';
import type { MetroAnnouncement } from '@/types/metro';

export default function MetroAnnouncementList({ announcements, emptyMessage }: {
  announcements: MetroAnnouncement[];
  emptyMessage: string;
}) {
  if (announcements.length === 0) {
    return <p className="py-8 text-center text-sm text-gray-500">{emptyMessage}</p>;
  }

  return (
    <div className="space-y-2">
      {announcements.map(announcement => {
        const content = metroAnnouncementText(announcement.Content);
        return (
          <article key={announcement.Id} className="rounded-xl border border-orange-100 bg-orange-50 p-4">
            <div className="flex items-start gap-2">
              <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 flex-none text-orange-500" />
              <div>
                <p className="text-sm font-medium text-orange-800">{metroAnnouncementText(announcement.Title)}</p>
                {content && <p className="mt-1 line-clamp-3 text-xs text-orange-700">{content}</p>}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
