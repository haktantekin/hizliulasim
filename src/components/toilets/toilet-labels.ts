import type { Toilet } from '@/lib/toilets/contracts';

export const kindLabels: Record<Toilet['kind'], string> = {
  public: 'Umumi tuvalet',
  mosque: 'Cami / ibadethane',
  shopping: 'Alışveriş noktası',
  fuel: 'Benzin istasyonu',
  transport: 'Ulaşım noktası',
  park: 'Park / yeşil alan',
  hospital: 'Hastane Tuvaleti',
  other: 'Diğer',
};

export const cardKindLabels = {
  ...kindLabels,
  mosque: 'Cami / ibadethane tuvaleti',
  shopping: 'AVM / alışveriş noktası tuvaleti',
  fuel: 'Benzin istasyonu tuvaleti',
};

export const feeLabels: Record<Toilet['fee'], string> = {
  yes: 'Ücretli',
  no: 'Ücretsiz',
  unknown: 'Ücret bilgisi yok',
};

export const accessLabels: Record<Toilet['access'], string> = {
  yes: 'Herkese açık',
  customers: 'Yalnızca müşterilere',
  permissive: 'Kurumun iznine bağlı',
  patients_visitors: 'Hasta ve ziyaretçiler için',
  unknown: 'Giriş bilgisi yok',
};

export const hospitalPinLabel = 'Harita işareti hastanenin konumunu gösterir.';
