import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

// Run from the repo root after refreshing the public archive index. No credentials.
export async function saveGuides(rows) {
  const archive = JSON.parse(await readFile('src/data/public-archives.snapshot.json', 'utf8'));
  const guides = archive.posts.filter(item => item.url.startsWith('/ulasim-rehberi/'));
  const byId = new Map(rows.map(row => [row.id, row]));
  const checked = guides.map(item => {
    const post = byId.get(item.id);
    if (!post || post.status !== 'publish' || post.content?.protected !== false ||
        !post.content.rendered.trim() || !post.categories.includes(37) ||
        !item.url.endsWith('/' + post.slug) || item.modified !== post.modified_gmt + 'Z' ||
        /<script|javascript:|\son(?:error|load)\s*=|<form/i.test(post.content.rendered)) {
      throw new Error('Recheck public guide ' + item.id);
    }
    const { id, status, date_gmt, modified_gmt, date, modified, slug, title, excerpt,
      content, categories, author, tags, hizliulasim_meta: meta, yoast_head_json: seo } = post;
    return {
      id, status, date_gmt, modified_gmt, date, modified, slug, title, excerpt, content, categories, author, tags,
      hizliulasim_meta: {
        _hizliulasim_latitude: meta?._hizliulasim_latitude,
        _hizliulasim_longitude: meta?._hizliulasim_longitude,
        _hizliulasim_faq: meta?._hizliulasim_faq,
      },
      yoast_head_json: { description: seo?.description },
    };
  });
  if (!checked.length || checked.length !== new Set(checked.map(item => item.slug)).size) {
    throw new Error('Empty or duplicate guide archive');
  }
  const snapshot = { checkedAt: new Date().toISOString(), posts: checked };
  await writeFile('src/data/public-guides.json.gz', gzipSync(JSON.stringify(snapshot), { level: 9 }));
  console.log('Verified public guides', checked.length);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const rows = [];
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const params = new URLSearchParams({
      categories: '37', per_page: '40', page: String(page), orderby: 'id', order: 'asc', status: 'publish',
      _fields: 'id,status,date_gmt,modified_gmt,date,modified,slug,title,excerpt,content,categories,author,tags,hizliulasim_meta,yoast_head_json.description',
    });
    const response = await fetch('https://cms.hizliulasim.com/wp-json/wp/v2/posts?' + params, {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error('Guide refresh failed ' + response.status);
    pages = Number(response.headers.get('X-WP-TotalPages'));
    if (!Number.isSafeInteger(pages) || pages < page) throw new Error('Invalid WP page count');
    rows.push(...await response.json());
  }
  await saveGuides(rows);
}
