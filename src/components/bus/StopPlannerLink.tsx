import Form from 'next/form';
import { Navigation } from 'lucide-react';
import { buildTransitPlannerStopOriginUrl } from '@/lib/transit/share-url';
import type { StopPageData } from './iett-page-data';

export default function StopPlannerLink({ stop }: { stop: StopPageData['stop'] }) {
  const href = buildTransitPlannerStopOriginUrl(stop);
  if (!href) return null;

  // Keep one planner action in the HTML. Submit the stop only when the rider asks for directions.
  const [action, query] = href.split('?');
  const fields = new URLSearchParams(query);
  return (
    <Form action={action} prefetch={false} className="max-w-full">
      {Array.from(fields, ([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button
        type="submit"
        className="inline-flex min-h-11 max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-dark-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-soft-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft-blue"
      >
        <Navigation aria-hidden="true" className="size-4 shrink-0" />
        Bu duraktan yol tarifi al
      </button>
    </Form>
  );
}
