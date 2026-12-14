import DataSourceNotice from '@/components/ui/DataSourceNotice';

const transferDate = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

export function AdanaBusTransferDate({ value }: { value: string }) {
  return (
    <p className="mt-2 text-xs text-gray-600">
      Son veri aktarımı <time dateTime={value} className="font-medium">{transferDate.format(new Date(value))}</time>
    </p>
  );
}

export default function AdanaBusSourceNotice() {
  return <DataSourceNotice sources={['adanaBusTimetables']}
    note="Planlı kalkış saatleri, duraklar ve güzergâh bilgileri Adana Büyükşehir Belediyesinin ulaşım rehberinden sağlanır." />;
}
