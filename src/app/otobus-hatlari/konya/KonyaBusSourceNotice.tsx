import DataSourceNotice from '@/components/ui/DataSourceNotice';

const sourceDateFormatter = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'Europe/Istanbul' });

export function KonyaBusSourceDate({ value }: { value: string }) {
  return (
    <p className="mt-2 text-xs text-gray-600">
      GTFS kaynak tarihi <time dateTime={value} className="font-medium">{sourceDateFormatter.format(new Date(value))}</time>
    </p>
  );
}

export default function KonyaBusSourceNotice() {
  return (
    <>
      <a href="https://atus.konya.bel.tr/atus/line-and-route" target="_blank" rel="noopener noreferrer"
        className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark-blue underline underline-offset-4">
        ATUS’ta güncel tarife ve güzergâhları aç
      </a>
      <DataSourceNotice sources={['konyaGtfs', 'konyaGtfsLicense']}
        note="Planlanan kalkışlar ve güzergâhlar Konya Büyükşehir Belediyesi’nin açık GTFS verisinden sağlanır. Son değişiklikler ATUS’ta yayımlanır." />
    </>
  );
}
