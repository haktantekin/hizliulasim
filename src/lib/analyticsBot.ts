// Match complete UA products, including tokens in "(compatible; ...)" comments.
// A URL or Android package containing the same name is not a crawler signature.
function product(names: RegExp): RegExp {
  return new RegExp('(?:^|[\\s(;,])(?:' + names.source + ')(?=$|[\\s/);,])', 'i');
}

const signatures = [
  ['googlebot', product(/Googlebot(?:-Image|-News|-Video|-Mobile|-Smartphone|-Desktop)?/)],
  ['google', product(/GoogleOther(?:-Image|-Video)?|Google-(?:InspectionTool|PageRenderer|Read-Aloud|Site-Verification|Safety|CloudVertexBot|Pinpoint)/)],
  ['google', product(/AdsBot-Google(?:-Mobile(?:-Apps)?)?|Mediapartners-Google|Storebot-Google|FeedFetcher-Google|DuplexWeb-Google|GoogleImageProxy|GoogleProducer/)],
  ['google', product(/PlayStore-Google|Google-(?:Calendar-Importer|Edu|analytics-postbacks)|GoogleDocs; apps-spreadsheets/)],
  ['bing', product(/bingbot|BingPreview|MicrosoftPreview|adidxbot|msnbot(?:-media)?|BingLocalBot/)],
  ['yandex', product(/Yandex(?:[a-z]*Bot|Images|Video|Media|Favicons|Webmaster|Blogs|Direct|Metrika)|YaDirectFetcher/)],
  ['gptbot', product(/GPTBot/)],
  ['oai_search', product(/OAI-SearchBot/)],
  ['chatgpt_user', product(/ChatGPT-User/)],
  ['claude_search', product(/Claude-SearchBot/)],
  ['claude_user', product(/Claude-User/)],
  ['claude_agent', product(/Claude-Agent/)],
  ['claudebot', product(/ClaudeBot/)],
  ['claude_legacy', product(/Claude-Web|anthropic-ai/)],
  ['perplexitybot', product(/PerplexityBot/)],
  ['perplexity_user', product(/Perplexity-User/)],
  ['gemini_notebook', product(/Google-GeminiNotebook|Google-NotebookLM/)],
  ['google_agent', product(/Google-Agent/)],
  ['other_search', product(/DuckDuckBot|Applebot|Baiduspider(?:-[a-z]+)?|Slurp|Sogou (?:web |[a-z]+ )?spider|PetalBot|MojeekBot|Qwantify|SeznamBot|meta-webindexer/)],
  ['ai', product(/Bytespider|meta-external(?:agent|fetcher)|cohere-ai|Amazonbot|CCBot|Diffbot|YouBot|MistralAI-User|DuckAssistBot/)],
  ['preview', product(/facebookexternalhit|facebookcatalog|Facebot|Twitterbot|LinkedInBot|Slackbot(?:-LinkExpanding)?|Slack-ImgProxy|Discordbot|TelegramBot|redditbot|Pinterestbot|SkypeUriPreview|vkShare|bitlybot/)],
  ['preview', /^WhatsApp\/[\d.]+(?: [A-Z])?$/i],
  ['seo', product(/AhrefsBot|AhrefsSiteAudit|SemrushBot(?:-[a-z]+)?|SiteAuditBot|DotBot|MJ12bot|DataForSeoBot|BLEXBot|Screaming Frog SEO Spider|SeobilityBot|Sitebulb|serpstatbot|OnCrawl/)],
  // CUBOT is an Android device brand.
  ['other', product(/(?!(?:cubot|i?robot)\b)[a-z0-9_-]{0,64}(?:bot|spider|crawler)|HeadlessChrome|Chrome-Lighthouse|ia_archiver/)],
] as const;

export type AnalyticsBot = (typeof signatures)[number][0];

/** A self-declared crawler family for reporting only. Never use it for access control. */
export function classifyAnalyticsBot(userAgent: string | null): AnalyticsBot | null {
  if (!userAgent) return null;
  for (const [family, pattern] of signatures) {
    if (pattern.test(userAgent)) return family;
  }
  return null;
}
