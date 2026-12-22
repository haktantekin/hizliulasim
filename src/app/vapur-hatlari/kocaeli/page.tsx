import RegionalPage from '@/components/bus/RegionalPage';
import { regions } from '@/lib/regional';
export const metadata = {
  title: 'Kocaeli Vapur Hatları ve İskeleler',
  alternates: { canonical: '/vapur-hatlari/kocaeli' },
};
export default function Page() {
  return <RegionalPage city={regions.find((x) => x.slug === 'kocaeli')!} ferry />;
}
