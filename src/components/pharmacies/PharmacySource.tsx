import { pharmacySources, type DutyPharmacyCollection } from '@/lib/transit/duty-pharmacies';

export default function PharmacySource({ collection, province }: { collection?: DutyPharmacyCollection; province?: string }) {
  const unavailable = collection?.automaticStatus === 'unavailable';
  const cities = collection?.coveredProvinces ?? [];
  const missing = unavailable || (collection?.automaticStatus === 'partial' && (!province || !cities.includes(province)));
  const sources = [...new Set(collection?.pharmacies.filter(item => !province || item.province === province).flatMap(pharmacySources))];
  return (
    <>
      {missing && (
        <p role="status" className="mb-2 text-sm text-gray-700">
          {unavailable ? 'Otomatik eczane listesi geçici olarak alınamıyor.'
            : province ? `${province} için otomatik liste henüz alınamadı.`
            : `Güncel kayıt bulunan il sayısı ${cities.length}/${collection?.provinces?.length ?? 81}. Liste eksik olabilir.`}
          {(!province || province === 'İstanbul') && !cities.includes('İstanbul') && (
            <> <a className="underline" href="https://www.istanbuleczaciodasi.org.tr/nobetci-eczane/">İstanbul Eczacı Odası’ndan kontrol et</a></>
          )}
          {' '}<a className="underline" href="https://www.turkiye.gov.tr/saglik-titck-nobetci-eczane-sorgulama">e-Devlet’ten kontrol et</a>
        </p>
      )}
      <p className="text-xs leading-relaxed text-gray-600">
        {sources.map(({ label, url }) => (
          <span key={url}>
            <a className="underline" href={url}>{label}</a>
            {url === 'https://eczaneadresi.com/' && <> · <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></>}
            {' · '}
          </span>
        ))}
        Saatler Türkiye saatine göre düzenlendi. Gitmeden önce eczaneyi arayarak nöbeti doğrulayın.
      </p>
    </>
  );
}
