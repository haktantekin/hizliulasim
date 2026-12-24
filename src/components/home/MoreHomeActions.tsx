'use client';

import { ChevronDown } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';

export default function MoreHomeActions({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  const openTop = useRef(0);

  function toggle() {
    const top = section.current?.getBoundingClientRect().top ?? 0;
    if (expanded) {
      // Return the control to the spot where the user opened the list.
      window.scrollBy({ top: top - openTop.current, behavior: 'instant' });
    } else {
      openTop.current = top;
      // Reveal the first new row above the bottom navigation on short screens.
      if (top > window.innerHeight - 240) {
        section.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }
    setExpanded(!expanded);
  }

  return (
    <div ref={section} className="mt-3 md:border-t md:border-slate-200 md:pt-3">
      <div className={expanded ? 'sticky top-[calc(var(--download-bar-height,0px)+env(safe-area-inset-top))] z-10 bg-white py-2 md:hidden' : 'md:hidden'}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="home-additional-actions"
          onClick={toggle}
          className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-brand-light-blue bg-blue-50 text-sm font-semibold text-brand-dark-blue hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-brand-soft-blue"
        >
          {expanded ? 'Alanı daralt' : 'Tümünü göster'}
          <ChevronDown aria-hidden className={expanded ? 'size-4 rotate-180' : 'size-4'} />
        </button>
      </div>
      <div id="home-additional-actions" className={expanded ? '' : 'hidden md:block'}>
        {children}
      </div>
    </div>
  );
}
