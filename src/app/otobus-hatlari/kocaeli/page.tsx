import RegionalPage, { regionMeta } from '@/components/bus/RegionalPage';
import { regions } from '@/lib/regional';
const city = regions.find((x) => x.slug === 'kocaeli')!;
export const metadata = regionMeta(city);
export default async function Page({ searchParams }: { searchParams: Promise<{ tur?: string }> }) {
  return <RegionalPage city={city} rail={(await searchParams).tur === 'tramvay'} />;
}
