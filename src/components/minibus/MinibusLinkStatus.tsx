'use client';

import { useLinkStatus } from 'next/link';
import { ChevronRight, LoaderCircle } from 'lucide-react';

export default function MinibusLinkStatus() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span role="status" className="shrink-0 text-brand-soft-blue">
      <LoaderCircle size={17} className="motion-safe:animate-spin" aria-hidden="true" />
      <span className="sr-only">Hat açılıyor…</span>
    </span>
  ) : (
    <ChevronRight size={17} className="shrink-0 text-gray-300 group-hover:text-brand-soft-blue" aria-hidden="true" />
  );
}
