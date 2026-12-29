import type { DutyPharmacyCollection } from '@/lib/transit/duty-pharmacies';

export default function PharmacySource({ collection, province }: { collection?: DutyPharmacyCollection; province?: string }) {
  const unavailable = collection?.automaticStatus === 'unavailable';
  const cities = collection?.coveredProvinces ?? [];
  const missing = unavailable || (collection?.automaticStatus === 'partial' && (!province || !cities.includes(province)));
  const localCities = new Set(collection?.pharmacies.filter(item => item.dutyDate).map(item => item.province));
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
        Veri: <a className="underline" href="https://eczaneadresi.com/">Eczane Adresi</a>
        {' · '}<a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        {localCities.has('Ankara') && <> · <a className="underline" href="https://www.aeo.org.tr/nobetci-eczaneler">Ankara Eczacı Odası</a></>}
        {localCities.has('İzmir') && <> · <a className="underline" href="https://openapi.izmir.bel.tr/api/ibb/nobetcieczaneler">İzmir Büyükşehir Belediyesi</a></>}
        {' · '}Saatler Türkiye saatine göre düzenlendi. Gitmeden önce eczaneyi arayarak nöbeti doğrulayın.
      </p>
    </>
  );
}
