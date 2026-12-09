import type { FareCard } from '../../lib/transit/fare-contract.ts';

export const effectiveDate = '2026-07-20';
export const verifiedDate = '2026-12-09';
export const istanbulkartTariff = 'https://tuhim.ibb.gov.tr/media/27491/%C4%B0stanbulkart.pdf';
export const minibusTariff = 'https://application2.ibb.gov.tr/tulasim/ucrettarife.aspx';
export const ferryTariff = 'https://sehirhatlari.istanbul/tr/ucret-tarifeleri';
export const minibusDistanceTariff = 'https://tuhim.ibb.gov.tr/media/27496/minibues-%C3%BCcret-tarifesi.pdf';
export const minibusDistanceBands = [[4000, 4300], [7000, 4500], [11000, 4600], [15000, 4700], [20000, 5200]] as const;
export const officialFareIndex = 'https://tuhim.ibb.gov.tr/ucret-tarifeler/';

// Kuruş, in the same column order as the municipal tariff.
export type CardAmounts = readonly [full: number, student: number, social: number, student30: number];
export type FareTier = readonly [maxStops: number, amounts: CardAmounts];
export type FerryFare = readonly [from: string, to: string, amounts: CardAmounts];
export type FixedBusFare = readonly [code: string, amounts: CardAmounts];
export type MinibusDistanceBand = readonly [maxMeters: number, amountKurus: number];

export interface TariffSource {
  effectiveDate: string;
  checkedAt: string;
  sourceUrl: string;
}

export interface IstanbulkartRates {
  standard: CardAmounts;
  transfers: readonly CardAmounts[];
  ferryTransfers: readonly CardAmounts[];
  islandFerry: CardAmounts;
  metrobus: readonly FareTier[];
  marmaray: readonly FareTier[];
  airportMetro: readonly FareTier[];
  t6: CardAmounts;
  ferryPairs: readonly FerryFare[];
  fixedBus: readonly FixedBusFare[];
  zonalBus: readonly string[];
  marmarayRefundMinutes: number;
}

export type IstanbulkartTariff = IstanbulkartRates & TariffSource;
export type MinibusDistanceTariff = TariffSource & { bands: readonly MinibusDistanceBand[] };
export const cardColumn: Record<FareCard, number> = { full: 0, student: 1, social: 2, student30: 3 };
export const standard: CardAmounts = [4620, 2255, 3308, 4158];
export const transfers: readonly CardAmounts[] = [
  [3440, 1121, 2116, 3096], [2642, 1062, 1650, 2378], [1718, 926, 1121, 1546],
];
export const ferryTransfers: readonly CardAmounts[] = [
  [4143, 1203, 2285, 3728], [3428, 1142, 1777, 3085], [2992, 994, 1203, 2693],
];
export const islandFerry: CardAmounts = [15123, 7564, 10585, 13610];
export const metrobus: readonly FareTier[] = [
  [1, [3308, 1458, 2047, 2977]], [2, [3957, 1587, 2446, 3561]], [3, [4620, 1848, 2835, 4158]],
  [9, [5281, 2109, 3308, 4753]], [15, [5800, 2255, 3354, 5220]],
  [21, [6069, 2255, 3566, 5462]], [27, [6267, 2255, 3566, 5640]],
  [33, [6403, 2255, 3761, 5763]], [Infinity, [6859, 2255, 3761, 6173]],
];
export const marmaray: readonly FareTier[] = [
  [7, [3740, 1813, 2658, 3366]], [14, [4774, 2232, 3292, 4297]],
  [21, [5511, 2658, 3872, 4960]], [28, [6356, 3023, 4508, 5720]],
  [35, [7424, 3553, 5303, 6681]], [43, [8217, 3713, 5729, 7395]],
];
export const airportMetro: readonly FareTier[] = [
  [3, [3740, 1813, 2658, 3366]], [6, [4234, 2080, 3045, 3810]],
  [8, [4789, 2339, 3416, 4310]], [10, [5374, 2597, 3787, 4836]],
  [12, [5990, 2855, 4158, 5391]], [14, [6639, 3113, 4530, 5975]],
  [16, [7319, 3372, 4901, 6587]],
];

const localBus: CardAmounts = [3308, 2255, 3308, 2977];
const doubleBus: CardAmounts = [9240, 4490, 6600, 8316];
export const fixedBus: readonly { codes: readonly string[]; amounts: CardAmounts }[] = [
  { codes: ['1', '3', '3A', '3B', '7', '11BE', '11C', '11CÜ', '12', '12A', '12C', '14C', '15C', '15K',
    '25', '25S1', '25S2', '25Y', '36S', '42K', '42KT', '78E', '78F', '86V', '98B', '98D', '134CK',
    '134GK', '134UK', '134YK', '142A', '142F', '142K', 'BM4', 'HT5'], amounts: localBus },
  { codes: ['121B', '121BS', '122C', '129L'], amounts: standard },
  { codes: ['25G', '40', '50G', '55G'], amounts: doubleBus },
  { codes: ['16D', '18D'], amounts: [4620, 4620, 4620, 4620] },
  { codes: ['H1', 'H2', 'H3', 'H6', 'H8', 'E10'], amounts: [9240, 9240, 9240, 9240] },
  { codes: ['E3'], amounts: [13860, 13860, 13860, 13860] },
  { codes: ['SG1'], amounts: [30030, 30030, 30030, 30030] },
  { codes: ['SG2'], amounts: [48510, 48510, 48510, 48510] },
];
export const zonalBus = [
  '76D', 'E59', 'E56', '79T', '121A', '122D', '122H', '122M', '122V', '122Y',
  '129T', '131V', '133P', '133AK', '134', '145M', '145T', '251', '256', '402', '403', '500T',
  '522', '522ST', '622', 'E57', 'E58',
];

export const ferryPairs: readonly FerryFare[] = [
  ['Üsküdar', 'Eminönü', [5852, 2844, 4179, 5266]],
  ['Ortaköy', 'Üsküdar', [5181, 2508, 3677, 4662]],
  ['Ortaköy', 'Kadıköy', [7107, 3427, 5097, 6395]],
  ['Üsküdar', 'Kadıköy', [6270, 3094, 4514, 5643]],
  ['Kadıköy', 'Eminönü', [6521, 3176, 4679, 5869]],
  ['Kadıköy', 'Karaköy', [6521, 3176, 4679, 5868]],
  ['Beşiktaş', 'Üsküdar', [5015, 2443, 3592, 4513]],
  ['Kabataş', 'Üsküdar', [5181, 2508, 3677, 4662]],
  ['Kadıköy', 'Beşiktaş', [6521, 3176, 4679, 5869]],
  ['Kadıköy', 'Kabataş', [6270, 3094, 4514, 5643]],
  ['Beykoz', 'Yeniköy', [5097, 2508, 3677, 4587]],
  ['Karaköy', 'Bostancı', [7690, 3761, 5517, 6920]],
  ['Aşiyan', 'Üsküdar', [6853, 3345, 4931, 6167]],
  ['Beykoz', 'Sarıyer', [6104, 3010, 4344, 5493]],
  ['Çengelköy', 'Kabataş', [6185, 3010, 4430, 5566]],
  ['İstinye', 'Çubuklu', [5015, 2443, 3592, 4513]],
  ['Avcılar', 'Bostancı', [19558, 9530, 13959, 17602]],
  ['Sirkeci', 'Harem', [5433, 2675, 3929, 4890]],
];

export const fallbackIstanbulkartTariff: IstanbulkartTariff = {
  effectiveDate, checkedAt: `${verifiedDate}T00:00:00+03:00`, sourceUrl: istanbulkartTariff,
  standard, transfers, ferryTransfers, islandFerry, metrobus, marmaray, airportMetro,
  t6: [3740, 1813, 2658, 3366], ferryPairs, zonalBus, marmarayRefundMinutes: 240,
  fixedBus: fixedBus.flatMap(({ codes, amounts }) => codes.map((code) => [code, amounts] as const)),
};

export const fallbackMinibusDistanceTariff: MinibusDistanceTariff = {
  effectiveDate, checkedAt: `${verifiedDate}T00:00:00+03:00`, sourceUrl: minibusDistanceTariff,
  bands: minibusDistanceBands,
};

export const bidirectionalBusIntegrations: readonly [readonly string[], readonly string[]][] = [
  [['16D'], ['4']],
  [['SM18', 'SM19'], ['18D', '18K']],
  [['319', '14BK', '15BK', '20U', '19', '19T', '14DK', '20E', '15TK', '130S', '18K', '19EK', '14A', '18D'], ['UK']],
];

// The İETT integration directory identifies these connections but does not give all gate and direction conditions.
export const unverifiedIntegrationGates: readonly [readonly string[], readonly string[]][] = [
  [['135', '136', '136Z', '137', '15D'], ['15BK', '15F', '11H', '15TK', '15']],
  [['17'], ['17L']],
  [['500T'], ['500L']],
  [['M5'], ['UM62', 'UM11', 'UM36', 'UM40', 'UM60', 'UM61', 'UM73', 'UM74', 'UM13', 'CM41', 'CM42', 'CM44']],
  [['M4'], ['KM31', 'KM32', 'KM33', 'KM34', 'KM35', 'KM36', 'KM37', 'KM41', 'KM42', 'KM43', 'KM44', 'KM45',
    'KM46', 'KM47', 'KM48', 'KM11', 'KM12', 'KM13', 'KM17', 'KM2', 'KM21', 'KM24', 'KM26']],
  [['122D', 'CM43'], ['131T', '14T', '9K', 'UM40']],
  [['M2'], ['HM1', 'HM2', 'HM3', 'HM4', '42Z']],
  [['M3'], ['MK11', 'MK12', 'MK22', 'MK31']],
  [['M9'], ['MK11', 'MK12', 'MK13', 'MK14', 'MK15', 'MK16', 'MK19', 'MK2', 'MK31']],
  [['M1', 'M1A', 'M1B'], ['73H']],
  [['M1B'], ['MK42']],
  [['M7'], ['MK53']],
  [['M1A', 'T1'], ['MK97']],
  [['50D'], ['T5']],
];
