export const analyticsSourceHeader = 'X-Hizliulasim-Analytics-Source';

export type AnalyticsSource = 'gemini' | 'google' | 'openai' | 'claude' | 'perplexity' | 'bing' | 'other' | 'unattributed';
type NamedSource = 'gemini' | 'google' | 'openai' | 'claude' | 'perplexity' | 'bing';

const sources = new Set<string>(['gemini', 'google', 'openai', 'claude', 'perplexity', 'bing', 'other', 'unattributed']);
const namedSources = ['gemini', 'google', 'openai', 'claude', 'perplexity', 'bing'] as const;
const campaignAliases = new Map<string, NamedSource>([
  ['gemini', 'gemini'],
  ['claude', 'claude'],
  ['perplexity', 'perplexity'],
  ['google', 'google'],
  ['openai', 'openai'],
  ['chatgpt', 'openai'],
  ['chat.openai.com', 'openai'],
  ['bing', 'bing'],
]);
const sourceDomains: Record<NamedSource, readonly string[]> = {
  // Gemini must precede the catch-all google.com suffix.
  gemini: ['gemini.google.com', 'bard.google.com', 'notebooklm.google.com', 'notebook.google'],
  claude: ['claude.ai', 'claude.com'],
  perplexity: ['perplexity.ai'],
  google: ['google.com', 'google.com.tr', 'google.co.uk', 'google.co.jp', 'google.de', 'google.fr', 'google.nl'],
  openai: ['openai.com', 'chatgpt.com'],
  bing: ['bing.com'],
};
const androidAppSources = new Map<string, NamedSource>([
  ['com.google.android.googlequicksearchbox', 'google'],
  ['com.openai.chatgpt', 'openai'],
  ['com.anthropic.claude', 'claude'],
  ['ai.perplexity.app.android', 'perplexity'],
  ['com.google.android.apps.bard', 'gemini'],
]);

export function isAnalyticsSource(value: string | null): value is AnalyticsSource {
  return value !== null && sources.has(value);
}

function belongsToDomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function getNamedSource(hostname: string): NamedSource | undefined {
  return namedSources.find((source) => sourceDomains[source].some((domain) => belongsToDomain(hostname, domain)));
}

export function classifyAnalyticsSource(search: string, referrer: string, siteHostname: string): AnalyticsSource {
  const campaign = new URLSearchParams(search).get('utm_source')?.trim().toLowerCase();
  if (campaign) {
    const domain = campaign.replace(/^www\./u, '');
    const source = campaignAliases.get(campaign)
      ?? namedSources.find((candidate) => sourceDomains[candidate].includes(domain));
    if (source) return source;
  }

  if (!referrer) return 'unattributed';
  try {
    const parsed = new URL(referrer);
    if (parsed.protocol === 'android-app:') return androidAppSources.get(parsed.hostname) ?? 'unattributed';
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'unattributed';

    const hostname = parsed.hostname.replace(/\.$/u, '');
    const ownDomain = siteHostname.toLowerCase().replace(/\.$/u, '').replace(/^www\./u, '');
    if (belongsToDomain(hostname, 'hizliulasim.com') || (ownDomain && belongsToDomain(hostname, ownDomain))) {
      return 'unattributed';
    }
    return getNamedSource(hostname) ?? 'other';
  } catch {
    return 'unattributed';
  }
}
