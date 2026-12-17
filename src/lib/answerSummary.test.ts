import assert from 'node:assert/strict';
import test from 'node:test';

import { extractAnswerSummary } from './answerSummary.ts';

test('removes a repeated plain lead but preserves later paragraphs and link targets', () => {
  const text = 'Şişhane’de İstiklal Caddesi çıkışını kullanıp Tünel’e yürüyün.';
  const lead = '<p>' + text + '</p>';
  const answer = '<p><strong>Kısa cevap:</strong> ' + text + '</p>';
  const rest = '<h2>Dönüş</h2>' + lead;
  assert.deepEqual(extractAnswerSummary(answer + lead + rest, ''), { summaryHtml: answer, contentHtml: rest });
  for (const extra of ['<p id="metro">' + text + '</p>', '<p><a href="/metro">' + text + '</a></p>']) {
    assert.equal(extractAnswerSummary(answer + extra, '').contentHtml, extra);
  }
});

test('retains extra directions in a repeated Emaar introduction and leaves alternatives visible', () => {
  const repeated = 'Göztepe Köprüsü üzerindeki Libadiye yönü durağından otobüse binerek Mobilyacılar Çarşısı durağında';
  const lead = '<p class="wp-block-paragraph">Emaar AVM nasıl gidilir sorusunun en pratik cevabı, otobüse aktarma yapmaktır. ' + repeated + ' inebilir ve karşıya geçebilirsiniz.</p>';
  const alternative = '<p>M5 ile gelenler Bulgurlu’da inebilir.</p>';
  const answer = '<p><strong>Kısa cevap:</strong> M4 metrosundan Göztepe’de inin. ' + repeated + ' inin.</p>';
  const result = extractAnswerSummary(lead + alternative + answer, '');
  assert.equal(result.summaryHtml, answer);
  assert.ok(result.contentHtml.includes('</summary>' + lead + '</details>' + alternative));
  const changed = answer.replace(repeated, 'Ünalan istasyonunda');
  assert.equal(extractAnswerSummary(lead + changed, '').contentHtml, lead);
});

test('moves an explicitly authored short answer out of the article body', () => {
  const contentHtml = [
    '<p>Bu giriş paragrafı konu hakkında genel bilgi verir ve gövdede kalmalıdır.</p>',
    '<h2>Ulaşım seçenekleri</h2>',
    '<p><strong>Kısa cevap:</strong> En hızlı seçenek metro ile meydana ulaşmaktır.</p>',
  ].join('');

  assert.deepEqual(extractAnswerSummary(contentHtml, 'Yedek özet'), {
    summaryHtml: '<p><strong>Kısa cevap:</strong> En hızlı seçenek metro ile meydana ulaşmaktır.</p>',
    contentHtml: '<p>Bu giriş paragrafı konu hakkında genel bilgi verir ve gövdede kalmalıdır.</p><h2>Ulaşım seçenekleri</h2>',
  });
});

test('uses the first meaningful paragraph when there is no explicit short answer', () => {
  const contentHtml = [
    '<p><img src="harita.jpg" alt="Harita"></p>',
    '<p>Otogara ulaşmanın en kolay yolu merkezi duraktan kalkan belediye otobüsüdür.</p>',
    '<h2>Alternatifler</h2>',
  ].join('');

  assert.deepEqual(extractAnswerSummary(contentHtml, ''), {
    summaryHtml: '<p>Otogara ulaşmanın en kolay yolu merkezi duraktan kalkan belediye otobüsüdür.</p>',
    contentHtml: '<p><img src="harita.jpg" alt="Harita"></p><h2>Alternatifler</h2>',
  });
});

test('uses a safely escaped excerpt when the content has no meaningful paragraph', () => {
  assert.deepEqual(
    extractAnswerSummary('<h2>Sefer saatleri</h2>', 'Hızlı & güvenli ulaşım <script> [&hellip;]'),
    {
      summaryHtml: '<p>Hızlı &amp; güvenli ulaşım &lt;script&gt;</p>',
      contentHtml: '<h2>Sefer saatleri</h2>',
    },
  );
});

test('does not render an empty generated summary', () => {
  assert.deepEqual(extractAnswerSummary('<h2>Başlık</h2>', ' [&hellip;] '), {
    summaryHtml: '',
    contentHtml: '<h2>Başlık</h2>',
  });
});
