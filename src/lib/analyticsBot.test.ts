import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyAnalyticsBot, type AnalyticsBot } from './analyticsBot.ts';

const chrome = 'Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const products: Record<AnalyticsBot, string[]> = {
  googlebot: ['Googlebot', 'googlebot/2.1', 'Googlebot-Image/1.0', 'Googlebot-News', 'Googlebot-Video/1.0'],
  google: [
    'GoogleOther-Video', 'Google-InspectionTool/1.0', 'AdsBot-Google-Mobile', 'Storebot-Google', 'Mediapartners-Google',
    'FeedFetcher-Google', 'PlayStore-Google', 'Google-Calendar-Importer', 'Google-Edu', 'Google-analytics-postbacks',
    'GoogleDocs; apps-spreadsheets',
  ],
  bing: ['bingbot/2.0', 'AdIdxBot/2.0', 'BingPreview/1.0b'],
  yandex: ['YandexBot/3.0', 'YandexImages/3.0', 'YandexRenderResourcesBot/1.0'],
  gptbot: ['GPTBot/1.2'],
  oai_search: ['OAI-SearchBot/1.4'],
  chatgpt_user: ['ChatGPT-User/1.0'],
  claude_search: ['Claude-SearchBot/1.0'],
  claude_user: ['Claude-User'],
  claude_agent: ['Claude-Agent'],
  claudebot: ['ClaudeBot/1.0'],
  claude_legacy: ['Claude-Web', 'anthropic-ai'],
  perplexitybot: ['PerplexityBot/1.0'],
  perplexity_user: ['Perplexity-User'],
  google_agent: ['Google-Agent'],
  gemini_notebook: ['Google-GeminiNotebook', 'Google-NotebookLM'],
  other_search: ['DuckDuckBot/1.1', 'Applebot/0.1', 'Baiduspider', 'Yahoo! Slurp', 'Sogou web spider/4.0', 'meta-webindexer/1.1'],
  ai: ['Bytespider', 'meta-externalagent/1.1'],
  preview: ['facebookexternalhit/1.1', 'Twitterbot/1.0', 'TelegramBot (like TwitterBot)', 'Slackbot-LinkExpanding 1.0', 'Discordbot/2.0'],
  seo: ['AhrefsBot/7.0', 'SemrushBot-SA', 'MJ12bot/v1.4', 'Screaming Frog SEO Spider/21.0'],
  other: ['ExampleBot/1.0', 'Some-Spider', 'ExampleCrawler/3.4', 'HeadlessChrome/130.0'],
};

for (const [expected, agents] of Object.entries(products)) {
  test('matches ' + expected + ' in standalone and browser-style user agents', () => {
    for (const agent of agents) {
      assert.equal(classifyAnalyticsBot(agent), expected, agent);
      assert.equal(classifyAnalyticsBot(chrome + ' (compatible; ' + agent + '; +https://example.com/)'), expected, agent);
    }
  });
}

test('distinguishes a WhatsApp preview from a visitor opening a link in the app', () => {
  assert.equal(classifyAnalyticsBot('WhatsApp/2.23.9.14 A'), 'preview');
  assert.equal(classifyAnalyticsBot(chrome + ' WhatsApp/2.23.9.14'), null);
});

test('leaves browser, app, ambiguous and unrelated product names unclassified', () => {
  for (const agent of [
    null, '', 'Google', 'Google-Extended', 'Gemini/1.0', 'com.anthropic.claude', 'ChatGPT/1.2026.1', 'YandexBrowser/25.6', 'Mozilla/5.0 (Android 14; CUBOT KingKong; wv)',
    chrome, chrome + ' GSA/344.0', chrome + ' YaBrowser/23.11.1 Yandex/1.0', chrome + ' EdgA/130.0',
    chrome + ' [FBAN/FB4A;FBAV/490.0]', chrome + ' Instagram 340.0', chrome + ' com.google.android.googlequicksearchbox',
    'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TP1A; wv) AppleWebKit/537.36 Version/4.0 Chrome/130 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 GSA/300.1 Mobile/15E148 Safari/604.1',
    'Googlebotics/1.0', 'Botany/2.0', 'SpiderMan', 'https://example.test/googlebot/2.1', 'com.example.googlebot',
    chrome + ' GoogleDocs/1.0', chrome + ' Google-Editor/1.0',
  ]) {
    assert.equal(classifyAnalyticsBot(agent), null, String(agent));
  }
});
