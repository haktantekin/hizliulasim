import gzip
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import regional
import regional_cities as cities


class SamsunTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for mod in (regional, cities):
            p = patch.object(mod, 'OUT', root)
            p.start()
            self.addCleanup(p.stop)
        self.snapshot = root / 'samsun.json.gz'
        self.base = 'https://samulas.com.tr/otobus-detay/'
        self.old = [{'url': self.base + str(i), 'name': 'R%d A-B' % i,
                     'blocks': [{'rows': ['01:01']}]} for i in range(1,83)]
        prev = {'groups': [{'items': self.old}], 'counts': {'lines': 82, 'linesDetails': 82}}
        self.before = gzip.compress(json.dumps(prev).encode())
        self.snapshot.write_bytes(self.before)
        self.listed = [{'text': 'R%d A-B' % i, 'id': i} for i in range(33,85)]
        self.cards = ''.join(
            f'<div class="pdf-line-box"><h3><span class="line-code">Ring</span> R{i} A - B</h3>'
            f'<a href="/assets/uploaded/line_pdfs/hat_{i}.pdf">PDF</a></div>'
            for i in range(1,34))
        self.wrong_pdf = False
        self.requests = []
        mocked = patch.object(cities,'fetch',side_effect=self.fetch)
        mocked.start()
        self.addCleanup(mocked.stop)

    def fetch(self,url,host):
        self.assertEqual(host,'samulas.com.tr')
        if '/api/' in url:
            return json.dumps({'data': {'data': self.listed,
                               'pagination': {'total': 52, 'totalPages': 1}}}).encode()
        if url.endswith('/sefer-bilgilendirme'):
            return self.cards.encode()
        self.assertTrue(url.startswith(self.base))
        self.requests.append(url)
        i = int(url.split('/')[-1])
        doc = 9 if self.wrong_pdf and i == 1 else i
        return (f'<h1>R{i} A-B</h1><a href="/assets/uploaded/line_pdfs/hat_{doc}.pdf">PDF</a>'
                '<section id="haftaIciContent"><div class="row border"><div>10:30</div>'
                '</div></section>').encode()

    def test_recheck_ring_routes_without_reusing_old_times(self):
        cities.samsun()
        data=json.loads(gzip.decompress(self.snapshot.read_bytes()))
        self.assertEqual(data['counts'],{'lines':84,'linesDetails':84})
        self.assertEqual(len(set(self.requests)),84)
        self.assertEqual(len(self.requests),84)
        self.assertTrue(all(r['blocks'][0]['rows']==['10:30'] for r in data['groups'][0]['items']))

    def test_incomplete_or_mismatched_sources_preserve_snapshot(self):
        self.wrong_pdf=True
        with self.assertRaisesRegex(ValueError, 'timetable'):
            cities.samsun()
        self.assertEqual(self.snapshot.read_bytes(),self.before)
        self.cards=''
        with self.assertRaisesRegex(ValueError, 'incomplete lines'):
            cities.samsun()
        self.assertEqual(self.snapshot.read_bytes(),self.before)
        self.listed.pop()
        with self.assertRaisesRegex(ValueError,'Incomplete SAMULAS'):
            cities.samsun()
        self.assertEqual(self.snapshot.read_bytes(),self.before)

    def test_never_follow_external_or_unlisted_history(self):
        self.old[0]['url']='https://example.org/otobus-detay/1'
        self.old[1]['name']='R2 Other'
        tree=cities.BeautifulSoup(self.cards,'html.parser')
        extra=list(cities.samsun_supplements({}, {'groups':[{'items':self.old}]}, tree))
        self.assertEqual(len(extra),31)
        self.assertTrue(all(url.startswith(self.base) for _,url,_ in extra))
