import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = 'https://hizliulasim.com';

  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/_next/static/', '/_next/image', '/api/transit/points?layer=guides$'],
      disallow: [
        '/api/',
        '/_next/',
        '/private/',
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
