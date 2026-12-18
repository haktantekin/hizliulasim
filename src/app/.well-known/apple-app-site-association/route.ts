import { appleSections } from '@/lib/mobileDownload';

export const dynamic = 'force-static';

export function GET() {
  const components = appleSections.flatMap(section => [
    { '/': '/' + section }, { '/': '/' + section + '/*' },
  ]);
  return Response.json({
    applinks: {
      details: [{
        appIDs: ['GTKFN2Q7WZ.com.hizliulasim.app'],
        components: [{ '/': '/' }, ...components],
      }],
    },
  });
}
