import assert from 'node:assert/strict';
import { test } from 'node:test';
import { articleMarkdown } from './agentArticle.ts';
import { isAgentPage, publicOrigin } from './agentPaths.ts';
import { createBotReporter } from '../app/api/analytics/bot-traffic.ts';

test('only public article and line routes may have Markdown representations', () => {
  for (const path of ['/ulasim-rehberi/parklar/koru', '/otobus-hatlari/500t', '/otobus-hatlari/konya/42-a',
    '/yuruyus-rotalari/istanbul/feshane-fener', '/saat-bilgileri/tren', '/rayli-sistemler/M2',
    '/minibus-hatlari/izmir/m07-ornek']) assert.equal(isAgentPage(path), true, path);
  for (const path of ['/api/data', '/profil', '/u/user', '/otobus-hatlari', '/otobus-hatlari/istanbul',
    '/otobus-hatlari/a/b', '/otobus-hatlari/../../../a', '/saat-bilgileri/%2e%2e', '/saat-bilgileri/name?x=1',
    '/rayli-sistemler/M2.md', '/ulasim-rehberi/x/y/z', '//host/a', '/minibus-hatlari/x/a']) {
    assert.equal(isAgentPage(path), false, path);
  }
});

test('timetables preserve columns, accented text, empty cells and absolute links', () => {
  const result = articleMarkdown(
    '<h2>İzmir</h2><script>drop</script><button>drop</button><p hidden>drop</p><img src="/drop">[map]' +
    '<table><tr><th>Tren</th><th>Saat</th><th>Not</th></tr>' +
    '<tr><td><a href="/saat-bilgileri/tren">Ekspres</a></td><td>08:00</td><td></td></tr>' +
    '<tr><td>A | B</td><td>09:00</td><td>Çarşamba</td></tr></table>' +
    '<a href="javascript:drop()">Başlık</a>', publicOrigin + '/saat-bilgileri/test');
  assert.match(result, /## İzmir/);
  assert.ok(result.includes('| Tren | Saat | Not |\n| --- | --- | --- |'));
  assert.ok(result.includes('| [Ekspres](https://hizliulasim.com/saat-bilgileri/tren) | 08:00 |  |'));
  assert.ok(result.includes('A \\| B') && result.includes('Çarşamba'));
  assert.doesNotMatch(result, /drop|javascript:|\[map\]/);
});

test('document requests keep the agent code but do not forward the raw UA or query', async t => {
  const send = t.mock.fn<typeof fetch>(async () => new Response(null, {status: 204}));
  const report = createBotReporter({ secret: 'test', wpApi: 'https://cms.example.com/wp-json/wp/v2', fetchImpl: send });
  for (const [agent, path, code] of [
    ['Claude-SearchBot', '/otobus-hatlari/500t.md', 'claude_search'],
    ['Perplexity-User', '/llms.txt', 'perplexity_user'],
    ['Google-GeminiNotebook', '/yuruyus-rotalari/istanbul/feshane-fener', 'gemini_notebook'],
  ]) {
    const req = new Request(publicOrigin + path + '?private=1', {
      headers: { 'User-Agent': agent + '/1.0', Accept: path.endsWith('.md') ? 'text/markdown' : '*/*' },
    });
    await report(req, path);
    const headers = new Headers(send.mock.calls.at(-1)?.arguments[1]?.headers);
    assert.equal(headers.get('X-Hizliulasim-Analytics-Agent'), code);
    assert.equal(headers.get('X-Hizliulasim-Analytics-Path'), path);
    assert.equal(headers.get('User-Agent'), null);
    assert.equal(report(req, '/profil.md'), null);
  }
  assert.equal(send.mock.callCount(), 3);
});
