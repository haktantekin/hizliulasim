import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { getCanonicalRequestUrl } = require('./canonicalRequestUrl.ts') as typeof import('./canonicalRequestUrl');

test('removes www and trailing slash in one canonical redirect', () => {
  const canonicalUrl = getCanonicalRequestUrl({
    requestUrl: 'https://www.hizliulasim.com/ulasim-rehberi/avmler/capacity-avm/',
    forwardedProtocol: 'https',
    host: 'www.hizliulasim.com',
  });

  assert.equal(canonicalUrl?.toString(), 'https://hizliulasim.com/ulasim-rehberi/avmler/capacity-avm');
});

test('returns null for an already canonical URL', () => {
  const canonicalUrl = getCanonicalRequestUrl({
    requestUrl: 'https://hizliulasim.com/ulasim-rehberi/avmler/capacity-avm',
    forwardedProtocol: 'https',
    host: 'hizliulasim.com',
  });

  assert.equal(canonicalUrl, null);
});

function redirectFor(requestUrl: string) {
  const { host, protocol } = new URL(requestUrl);
  return getCanonicalRequestUrl({ requestUrl, host, forwardedProtocol: protocol.slice(0, -1) });
}

test('verified moves combine protocol, domain, path and slash in one hop and preserve the query', () => {
  for (const [from, to] of [
    ['/blog/iletisim', '/iletisim'],
    ['/anasayfa', '/'],
    ['/eglence-merkezleri', '/ulasim-rehberi/eglence-merkezleri'],
    ['/ulasim-rehberi/okullar/23-nisan-kaptanoglu-ilkokulu', '/ulasim-rehberi/okullar'],
    ['/ulasim-rehberi/saat-bilgileri/polatli-sincan', '/saat-bilgileri/polatli-sincan'],
    [
      '/ulasim-rehberi/ulasim-yapilari/fethi-pasa-korusu-sosyal-tesisleri',
      '/ulasim-rehberi/sosyal-tesisler/fethi-pasa-korusu-sosyal-tesisleri',
    ],
    ['/ulasim-rehberi/nasil-giderim/cevahir-avm', '/ulasim-rehberi/avmler/cevahir-avm'],
    ['/blog/avmler/flyinn-avm', '/ulasim-rehberi/avmler/flyinn-avm'],
    ['/ulasim-rehberi/ulasim-rehberi/pendik-yht-gari', '/ulasim-rehberi/ulasim-yapilari/pendik-yht-gari'],
    ['/saat-bilgileri/ankara-eskisehir-hizli-tren-saatleri', '/saat-bilgileri/eskisehir-ankara-hizli-tren-saatleri'],
    ['/deniz-ulasimi/deniz-ulasimi/um61', '/otobus-hatlari/um61'],
    ['/ne-kadar-yakar/ne-kadar-yakar', '/ne-kadar-yakar'],
  ]) {
    const url = redirectFor('http://www.hizliulasim.com' + from + '/?q=%C3%BC&a=1&a=2');
    assert.equal(url?.href, 'https://hizliulasim.com' + to + '?q=%C3%BC&a=1&a=2');
    assert.equal(redirectFor(url.href), null);
  }
});

test('both Cemil Topuzlu aliases lead straight to the Harbiye guide', () => {
  const target = 'https://hizliulasim.com/ulasim-rehberi/sinema-tiyatrolar/harbiye-cemil-topuzlu-acikhava';
  for (const section of ['sinema-tiyatrolar', 'ulasim-yapilari', 'nasil-giderim']) {
    const old = 'https://www.hizliulasim.com/ulasim-rehberi/' + section + '/cemil-topuzlu-acikhava-tiyatrosu-nasil-gidilir/';
    assert.equal(redirectFor(old)?.href, target);
  }
  assert.equal(redirectFor(target), null);
});

test('line casing is normalized once, without redirecting UTF-8 escapes to themselves', () => {
  const root = 'https://hizliulasim.com/otobus-hatlari/';
  for (const [input, normalized] of [
    ['11%C3%9CS', '11%C3%BCs'], ['11ÜS', '11%C3%BCs'], ['15%C3%87K', '15%C3%A7k'],
    ['89M', '89m'], ['19V-1', '19v-1'], ['%C4%B0Z', 'iz'],
  ]) {
    const result = redirectFor(root + input + '/?yon=1');
    assert.equal(result?.href, root + normalized + '?yon=1');
    assert.equal(redirectFor(result.href), null);
  }
  for (const slug of ['11%C3%BCs', '11%c3%bcs', '11üs', '11us', 'KM%2F1', 'A%ZZ', '11%252Ftest', 'ankara/442']) {
    assert.equal(redirectFor(root + slug), null, slug);
  }
});

test('the former train and guide links resolve directly to published pages', () => {
  const replacements = [
    ['/saat-bilgileri/baskentray-tren-saatleri', '/saat-bilgileri/ankara-banliyo-tren-saatleri'],
    ['/ulasim-rehberi/nasil-giderim/bolu-yedigoller', '/ulasim-rehberi/goller/bolu-yedigoller-milli-parki'],
  ];
  for (const section of ['nasil-giderim', 'ulasim-rehberi']) {
    replacements.push(
      ['/ulasim-rehberi/' + section + '/hacet-deresi', '/ulasim-rehberi/korular/hacetderesi-tabiat-parki'],
      ['/ulasim-rehberi/' + section + '/elmadag-kayak-merkezine-nasil-gidilir',
        '/ulasim-rehberi/turistik-yerler/elmadag-kayak-merkezi'],
    );
  }
  for (const [source, target] of replacements) {
    const url = redirectFor('https://www.hizliulasim.com' + source + '/?ref=old');
    assert.equal(url?.href, 'https://hizliulasim.com' + target + '?ref=old');
    assert.equal(redirectFor(url.href), null);
  }
});

test('near matches and unverified routes are not redirected', () => {
  for (const path of ['/deniz-ulasimi/km45', '/deniz-ulasimi/um61/eski', '/otobus-hatlari/34t',
    '/saat-bilgileri/baskentray-tren-saatleri-yeni', '/ulasim-rehberi/ulasim-rehberi/yeni-mekan', '/$', '/&']) {
    assert.equal(redirectFor('https://hizliulasim.com' + path), null);
  }
});
