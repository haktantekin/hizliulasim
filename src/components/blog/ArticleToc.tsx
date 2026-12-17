import { ChevronDown, ListTree } from 'lucide-react';
import type { TocHeading } from '@/lib/articleToc';

interface ArticleTocProps {
  headings: TocHeading[];
}

type Section = { title: TocHeading; children: TocHeading[] };

function HeadingLink({ heading }: { heading: TocHeading }) {
  return (
    <a href={'#' + heading.id}
      className="flex min-h-11 items-center rounded-lg px-3 py-2 text-sm leading-snug text-gray-700 hover:bg-blue-50 hover:text-brand-soft-blue">
      {heading.text}
    </a>
  );
}

function Sections({ sections }: { sections: Section[] }) {
  return (
    <ul className="divide-y divide-gray-100">
      {sections.map(({ title, children }) => (
        <li key={title.id}>
          <HeadingLink heading={title} />
          {children.length > 0 && (
            <details className="ml-3 border-l-2 border-brand-light-blue pl-1">
              <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-sm font-medium text-brand-soft-blue">
                {children.length} alt başlık
              </summary>
              <ul>{children.map(h => <li key={h.id}><HeadingLink heading={h} /></li>)}</ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function ArticleToc({ headings }: ArticleTocProps) {
  if (!headings.length) return null;

  const sections: Section[] = [];
  const top = headings.reduce((level, heading) => Math.min(level, heading.level), 6);
  for (const title of headings) {
    const parent = sections.at(-1);
    if (headings.length > 8 && parent && title.level > top) parent.children.push(title);
    else sections.push({ title, children: [] });
  }
  const limit = sections.length > 6 ? 5 : sections.length;

  return (
    <nav aria-label="İçindekiler" className="mb-6 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <details className="group">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-3 text-brand-soft-blue transition-colors hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
          <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-brand-light-blue/50">
            <ListTree className="h-4 w-4" aria-hidden />
          </span>
          <span className="flex-1 text-sm font-semibold">İçindekiler</span>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500">
            {headings.length} bölüm
          </span>
          <ChevronDown
            className="h-4 w-4 flex-none text-gray-400 transition-transform duration-200 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="border-t border-gray-100 px-3 py-3">
          <Sections sections={sections.slice(0, limit)} />
          {sections.length > limit && (
            <details className="border-t border-gray-100">
              <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold text-brand-soft-blue">
                Diğer {sections.length - limit} başlık
              </summary>
              <Sections sections={sections.slice(limit)} />
            </details>
          )}
        </div>
      </details>
    </nav>
  );
}