import { fold, type Answer, type Context } from './types.ts';
import { category } from './nearby.ts';
import { sample, type Topic } from './statistics.ts';

function topicOf(x: string, context: Context, answer: Answer): Topic {
  const kind = category(x);
  if (kind === 'toilet' && x.includes('ucretsiz')) return 'freeToilet';
  if (kind === 'toilet' && x.includes('engelli')) return 'accessibleToilet';
  if (kind === 'parking' || kind === 'ispark') {
    if (x.includes('bos yer')) return kind === 'parking' ? 'space' : 'isparkSpace';
    if (x.includes('ucretsiz')) return 'freeParking';
    if (/ucret|fiyat|kac tl|ne kadar/.test(x)) return 'parkingFee';
  }
  if (kind === 'fuel' && x.includes('lpg')) return 'lpg';
  if (kind && !context.stop) return kind;
  if (/bakiye/.test(x)) return 'balance';
  if (/abonman|aylik kart/.test(x)) return 'monthly';
  if (/ogrenci/.test(x)) return 'student';
  if (/ucret|fiyat|kac tl|kac lira|ne kadar tut/.test(x)) return 'fare';
  if (/istanbulkart|kentkart|akbil|ulasim kart|kart dol|kart yuk/.test(x)) return 'card';
  if (/kayip|unuttum/.test(x)) return 'lost';
  if (/engelli|engelsiz|asansor|tekerlekli/.test(x)) return 'accessible';
  if (/gece/.test(x)) return 'night';
  if (/iptal/.test(x)) return 'cancel';
  if (/bisiklet/.test(x)) return 'bike';
  if (/evcil|kopek|kedi/.test(x)) return 'pets';
  if (/trafik|yol durumu/.test(x)) return 'traffic';
  if (/sarj/.test(x)) return 'charging';
  if (/taksi\b/.test(x)) return 'taxi';
  if (/hava durumu/.test(x)) return 'weather';
  if (/kac durak/.test(x)) return 'distance';
  if (/ne kadar sur|kac (dakika|dk) sur/.test(x)) return 'duration';
  if (/kac dakika|kac dk|ne zaman gelir|canli|varis/.test(x) || answer.topic === 'live') return 'live';
  if (context.stop) return /planli|sefer|saat|kalk/.test(x) ? 'stopTime' : 'stopLines';
  if (/vapur|feribot/.test(x) || answer.topic === 'ferry')
    return /sefer|saat|kalk/.test(x) ? 'ferryTime' : 'ferry';
  if (/aktarma/.test(x)) return 'transfer';
  if (/havaliman|havaalan/.test(x) && !context.publicCode) return 'airport';
  if (answer.topic) return answer.topic;
  if (/marmaray/.test(x)) return 'marmaray';
  if (/nasil gid|nasil git|nasil ulas|yol tarif|nereden nereye/.test(x)) return 'directions';
  if (/durak|geciyor|guzergah|ugrar/.test(x) && !/sefer|saat|kalk/.test(x))
    return context.mode === 'mini' ? 'mini' : 'route';
  if (context.when === 'last' || /\bson\b/.test(x)) return 'last';
  if (context.when === 'first' || /\bilk\b/.test(x)) return 'first';
  if (/saat|sefer|kalk/.test(x) || context.publicCode) return 'schedule';
  if (context.mode === 'mini' || /minibus|dolmus/.test(x)) return 'mini';
  if (/otobus|iett|hat\b/.test(x)) return 'bus';
  return 'other';
}
export function questionSample(text: string, context: Context, reply: Answer) {
  const topic = topicOf(fold(text), context, reply);
  const noDirectAnswer = [
    'fare',
    'student',
    'balance',
    'monthly',
    'card',
    'charging',
    'weather',
    'pets',
    'lost',
    'bike',
    'traffic',
    'taxi',
  ].includes(topic);
  const result =
    (!reply.outcome || reply.outcome === 'ok') && noDirectAnswer && !reply.topic
      ? 'unsupported'
      : reply.outcome || 'ok';
  return sample(topic, result, context);
}
