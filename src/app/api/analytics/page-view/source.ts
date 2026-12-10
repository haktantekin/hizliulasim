export const analyticsSourceHeader = 'X-Hizliulasim-Analytics-Source';

export type AnalyticsSource = 'google' | 'openai' | 'bing' | 'other' | 'unattributed';
type NamedSource = 'google' | 'openai' | 'bing';

const sources = new Set<string>(['google', 'openai', 'bing', 'other', 'unattributed']);
const namedSources = ['google', 'openai', 'bing'] as const;
const campaignAliases = new Map<string, NamedSource>([
  ['google', 'google'],
  ['openai', 'openai'],
  ['chatgpt', 'openai'],
  ['chat.openai.com', 'openai'],
  ['bing', 'bing'],
]);
const sourceDomains: Record<NamedSource, readonly string[]> = {
  google: ['google.com', 'google.com.tr', 'google.co.uk', 'google.co.jp', 'google.de', 'google.fr', 'google.nl'],
  openai: ['openai.com', 'chatgpt.com'],
  bing: ['bing.com'],
};
const androidAppSources = new Map<string, NamedSource>([
  ['com.google.android.googlequicksearchbox', 'google'],
  ['com.openai.chatgpt', 'openai'],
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
