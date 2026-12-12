import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchTransitGuidePoints } from './wordpress.ts';

function source(changedPage?: number) {
  let active = 0;
  let peak = 0;
  const fetcher = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/categories')) {
      return Response.json([{ id: 37, parent: 0, slug: 'ulasim-rehberi' }], { headers: { 'X-WP-TotalPages': '1' } });
    }
    const page = Number(url.searchParams.get('page'));
    active++;
    peak = Math.max(active, peak);
    await new Promise(resolve => setTimeout(resolve, page % 2 === 0 ? 15 : 1));
    active--;
    return Response.json([{
      id: page, title: { rendered: 'Rehber ' + page }, slug: 'rehber-' + page, categories: [37],
      hizliulasim_meta: { _hizliulasim_latitude: '41.05', _hizliulasim_longitude: '29.03' },
    }], { headers: { 'X-WP-TotalPages': page === changedPage ? '6' : '5' } });
  };
  return { fetcher, peak: () => peak };
}

test('guide fetch keeps CMS order and uses at most two concurrent page requests', async () => {
  const { fetcher, peak } = source();
  const result = await fetchTransitGuidePoints(fetcher);
  assert.deepEqual(result.map(point => point.id), ['1', '2', '3', '4', '5']);
  assert.equal(peak(), 2);
});
test('rejects a changed page count before a partial guide list can be cached', async () => {
  await assert.rejects(fetchTransitGuidePoints(source(3).fetcher), /pagination/);
});
