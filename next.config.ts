import type { NextConfig } from "next";
import { loadRedirectManifestWithFallback } from "./src/lib/redirectManifest";
import { hasLegacyContentSegment } from "./src/lib/legacyContentPaths";
import { getContentRedirect } from "./src/lib/contentRedirects";
import { BROKEN_DURAK_SLUGS, BROKEN_HAT_SLUGS } from "./src/broken-redirects";
import redirectSnapshot from "./src/data/redirects.snapshot.json";
import { walkingRouteCities, walkingRouteCityPath } from "./src/lib/walkingRoutes";

const PERMANENT_CATEGORY_ALIASES = [
  { source: '/hakkimizda', destination: '/kunye', statusCode: 301 as const },
  {
    source: '/ulasim-rehberi/avmlar/:path*',
    destination: '/ulasim-rehberi/avmler/:path*',
    statusCode: 301 as const,
  },
  ...walkingRouteCities.map(({ slug, cmsSlug }) => ({
    source: `${walkingRouteCityPath(cmsSlug)}/:path*`,
    destination: `${walkingRouteCityPath(slug)}/:path*`,
    statusCode: 301 as const,
  })),
];

const stopAssets = ['./build/stop-assets/*.bin'];
const nextConfig: NextConfig = {
  // Use the same mobile renderer in development and VDS builds.
  turbopack: {
    rules: {
      'maplibre-gl.js': {
        condition: 'browser' as const,
        loaders: ['./scripts/harita/compact-maplibre.cjs'],
      },
    },
  },
  webpack(config, { isServer }) {
    if (!isServer) {
      config.module.rules.push({
        test: /[\\/]maplibre-gl[\\/]dist[\\/]maplibre-gl\.js$/,
        use: ['./scripts/harita/compact-maplibre.cjs'],
      });
    }
    return config;
  },
  trailingSlash: false,
  skipTrailingSlashRedirect: true,
  outputFileTracingIncludes: {
    '/\\[mainCategory\\]/\\[category\\]': ['./src/data/public-guides.json.gz'],
    '/\\[mainCategory\\]/\\[category\\]/\\[slug\\]': ['./src/data/public-guides.json.gz'],
    '/api/atmler': ['./src/data/atms.json.gz'],
    '/api/ankara-mekanlari': ['./src/data/ankara-workplaces.json.gz'],
    '/api/izmir-mekanlari': ['./src/data/izmir-workplaces.json.gz'],
    '/api/istanbul-mekanlari': ['./src/data/istanbul-workplaces.json.gz'],
    // The trace matcher uses substring matching. Keep these bytes out of the /live endpoint.
    '/api/transit/nearby-departures(?!/)': stopAssets,
    '/otobus-duraklari/\\[durakSlug\\]': stopAssets,
    '/api/cron/stop-hours': stopAssets,
    '/api/iett/hatlar': stopAssets,
    '/api/iett/durak-detay': stopAssets,
    '/otobus-hatlari/\\[hatKodu\\]': ['./src/data/regional/*.json.gz'],
    '/api/bolgesel/*/*': ['./src/data/regional/*.json.gz'],
    '/api/bolgesel/*': ['./src/data/regional/*.json.gz'],
    '/api/assistant': ['./src/data/regional/*.json.gz', './src/data/minibus-cities/*.json.gz', './src/data/gaziantep*.gz'],
    '/otobus-hatlari/kocaeli*': ['./src/data/regional/kocaeli.json.gz'],
    '/otobus-hatlari/kocaeli/*': ['./src/data/regional/kocaeli.json.gz'],
    '/vapur-hatlari/kocaeli': ['./src/data/regional/kocaeli.json.gz'],
    '/minibus-hatlari': ['./src/data/minibus-cities/*.json.gz'],
    '/minibus-hatlari/**': ['./src/data/minibus-cities/*.json.gz'],
    '/sitemaps/*': ['./src/data/regional/kocaeli.json.gz', './src/data/minibus-cities/*.json.gz'],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cms.hizliulasim.com",
        port: "",
        pathname: "/wp-content/**",
      },
      {
        protocol: "https",
        hostname: "maps.googleapis.com",
        port: "",
        pathname: "/maps/api/place/photo",
      },
    ],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 31536000, // 1 year
  },
  experimental: {
    ...(process.env.HU_BUILD_ON_VDS === '1' ? { cpus: 2 } : {}),
    turbopackChunking: {
      generateComponentChunks: true,
      priorityRoutes: [
        /^\/$/,
        /^\/ulasim-rehberi(?:\/|$)/,
      ],
    },
  },
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production',
  },
  logging: {
    incomingRequests: {
      // Shared planner URLs can carry rounded coordinates in their query strings.
      ignore: [/^\/yol-tarifi\/*\?/],
    },
  },
  // Route Markdown before dynamic article and line pages without another HTTP request.
  async rewrites() {
    const family = ':root(ulasim-rehberi|saat-bilgileri|yuruyus-rotalari|ne-kadar-yakar|otobus-hatlari|minibus-hatlari|rayli-sistemler)';
    return {
      beforeFiles: [
        { source: '/' + family + '/:slug.md', destination: '/markdown/:root/:slug.md' },
        { source: '/' + family + '/:group/:slug.md', destination: '/markdown/:root/:group/:slug.md' },
      ],
    };
  },
  // Resolve ordinary CMS-managed redirects at build time so page requests do not boot WordPress.
  async redirects() {
    const {
      manifest,
      usedFallback,
      refreshError,
    } = await loadRedirectManifestWithFallback({
      fallbackPayload: redirectSnapshot,
      minimumRules: 100,
    });
    if (usedFallback) {
      console.warn(
        `CMS redirect manifest could not be refreshed; using ${manifest.length} checked-in rules.`,
        refreshError,
      );
    }

    // Legacy and generated broken-route rules keep their existing middleware behavior.
    const redirects = manifest
      .filter((rule) => {
        if (hasLegacyContentSegment(rule.source)) return false;
        // Config redirects run before proxy. Do not let older CMS targets override verified paths.
        if (getContentRedirect(rule.source)) return false;
        if (rule.source === '/hakkimizda' || rule.source.toLowerCase() === '/otobus-hatlari/e-3') return false;

        const stopMatch = rule.source.match(/^\/otobus-duraklari\/([^/]+)$/);
        if (stopMatch && BROKEN_DURAK_SLUGS.has(stopMatch[1])) return false;
        // Legacy CMS catch-alls must not shadow a stop with its own data.
        if (stopMatch && /-\d{6}$/.test(stopMatch[1]) && rule.destination === '/otobus-hatlari') return false;

        const routeMatch = rule.source.match(/^\/otobus-hatlari\/([^/]+)$/);
        if (routeMatch && BROKEN_HAT_SLUGS.has(routeMatch[1])) return false;

        return true;
      });
    const allRedirects = [...redirects, ...PERMANENT_CATEGORY_ALIASES];
    if (allRedirects.length > 2048) {
      throw new Error(`Redirect count (${allRedirects.length}) exceeds Vercel's 2048 static rule limit`);
    }
    return allRedirects;
  },
  // Security and performance headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
        ],
      },
      {
        source: '/yol-tarifi',
        headers: [
          {
            // Route-sharing coordinates and place names must stay out of same-origin referrers.
            key: 'Referrer-Policy',
            value: 'strict-origin',
          },
        ],
      },
      {
        source: '/canli-yolculuk',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Permissions-Policy', value: 'geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value: `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}; object-src 'none'; frame-ancestors 'none'`,
          },
        ],
      },
      // Cache static assets
      {
        source: '/fonts/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
