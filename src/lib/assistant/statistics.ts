import { cities } from './query.ts';
import type { Context } from './types.ts';

// These are report titles, never substrings supplied by a visitor.
const questions = {
  schedule: 'Sefer saatleri nedir?',
  first: 'İlk sefer kaçta?',
  last: 'Son sefer kaçta?',
  route: 'Hangi duraklardan geçiyor?',
  live: 'Araç ne zaman gelir?',
  stopLines: 'Duraktan hangi hatlar geçiyor?',
  stopTime: 'Duraktan ne zaman geçer?',
  directions: 'Nasıl giderim?',
  guide: 'Bu yere nasıl ulaşırım?',
  ferry: 'Hangi vapurla gidebilirim?',
  ferryTime: 'Vapur saatleri nedir?',
  marmaray: 'Marmaray durakları hangileri?',
  rail: 'Raylı sistem durakları hangileri?',
  distance: 'Kaç durak var?',
  duration: 'Yolculuk kaç dakika sürer?',
  transfer: 'Nerede aktarma yapabilirim?',
  mini: 'Minibüs güzergâhı nedir?',
  bus: 'Hangi otobüse binebilirim?',
  toilet: 'En yakın tuvalet nerede?',
  freeToilet: 'Yakında ücretsiz tuvalet var mı?',
  accessibleToilet: 'En yakın engelli tuvaleti nerede?',
  parking: 'En yakın otopark nerede?',
  freeParking: 'Yakında ücretsiz otopark var mı?',
  ispark: 'En yakın İSPARK nerede?',
  space: 'Yakında boş otopark var mı?',
  isparkSpace: 'Hangi İSPARK’ta boş yer var?',
  fuel: 'En yakın benzinlik nerede?',
  lpg: 'Yakında LPG istasyonu var mı?',
  pharmacy: 'En yakın nöbetçi eczane nerede?',
  stop: 'En yakın durak nerede?',
  fare: 'Yolculuk ücreti ne kadar?',
  parkingFee: 'Otopark ücreti ne kadar?',
  balance: 'Kart bakiyesi nasıl öğrenilir?',
  student: 'Öğrenci tarifesi nedir?',
  monthly: 'Abonman ücreti ne kadar?',
  card: 'Ulaşım kartı nasıl alınır veya doldurulur?',
  accessible: 'Engelsiz ulaşım seçeneği var mı?',
  airport: 'Havalimanına nasıl giderim?',
  night: 'Gece seferi var mı?',
  bike: 'Bisikletle ulaşım mümkün mü?',
  pets: 'Evcil hayvan taşınabilir mi?',
  cancel: 'Sefer iptal edildi mi?',
  lost: 'Kayıp eşya için ne yapmalıyım?',
  traffic: 'Trafik ve yol durumu nasıl?',
  charging: 'En yakın şarj istasyonu nerede?',
  taxi: 'Taksi bilgisi nedir?',
  weather: 'Hava durumu nasıl?',
  other: 'Diğer / konu tanınamadı',
};
const days = { C: 'Hafta içi', I: 'Cumartesi', P: 'Pazar', IP: 'Hafta sonu', today: 'Bugün', tomorrow: 'Yarın' };
export type Topic = keyof typeof questions;
export type Outcome =
  | 'ok'
  | 'clarify'
  | 'unknown'
  | 'empty'
  | 'location'
  | 'login'
  | 'error'
  | 'timeout'
  | 'unsupported';
const outcomes: Outcome[] = [
  'ok',
  'clarify',
  'unknown',
  'empty',
  'location',
  'login',
  'error',
  'timeout',
  'unsupported',
];
const lineCode = /^(?=.{1,10}$)(?:[A-Z]{0,3}\d{1,4}[A-Z]{0,2}(?:-[A-Z0-9]{1,3})?|[A-Z]{1,3}-\d{1,3}|SRY)$/;

export function sample(topic: Topic, result: Outcome, context?: Context) {
  // Only codes resolved from the public line directory can be included.
  const code = context?.publicCode?.toUpperCase() || '';
  const line = lineCode.test(code) ? code : '';
  const city =
    context && (line || context.mode === 'mini') && Object.hasOwn(cities, context.city) ? context.city : '';
  const day =
    context?.day && Object.hasOwn(days, context.day) && ['schedule', 'last', 'first', 'night'].includes(topic)
      ? context.day
      : '';
  return { topic, result, city, line, day, mini: context?.mode === 'mini' };
}

// Reconstruct the title on the server. No text, URL, coordinates or session ID may pass through.
export function questionPayload(data: Record<string, unknown>) {
  const { topic, result, city, line, day, mini } = data;
  if (
    Object.keys(data).length !== 6 ||
    typeof topic !== 'string' ||
    !Object.hasOwn(questions, topic) ||
    typeof result !== 'string' ||
    !outcomes.includes(result as Outcome) ||
    typeof mini !== 'boolean' ||
    typeof day !== 'string' ||
    (day && !Object.hasOwn(days, day)) ||
    typeof city !== 'string' ||
    (city && !Object.hasOwn(cities, city)) ||
    typeof line !== 'string' ||
    (line && (!city || !lineCode.test(line)))
  )
    return null;
  const question = [
    city && cities[city],
    mini && topic !== 'mini' && 'Minibüs',
    line,
    day && days[day as keyof typeof days],
    questions[topic as Topic],
  ]
    .filter(Boolean)
    .join(' · ');
  return { question, result };
}
