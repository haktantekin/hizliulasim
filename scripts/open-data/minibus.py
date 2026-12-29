"""Daily per-province minibus snapshots. A failed import keeps the previous file."""
import concurrent.futures
import datetime as dt
import gzip
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import urljoin, urlparse, parse_qs

from bs4 import BeautifulSoup
from regional import download

OUT = Path(os.environ.get('HU_MINIBUS_DIR') or 'src/data/minibus-cities')
TODAY = dt.datetime.now(dt.timezone(dt.timedelta(hours=3))).date().isoformat()
FIXTURES = {}
if os.getenv('MINIBUS_INPUT'):
    FIXTURES = {p.read_text(encoding='utf8').strip(): p.with_suffix('')
                for p in Path(os.environ['MINIBUS_INPUT']).glob('*.url')}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def link(base, href):
    url = urljoin(base, href)
    p = urlparse(url)
    require(p.scheme == 'https' and p.netloc.removeprefix('www.') ==
            urlparse(base).netloc.removeprefix('www.'), 'Unexpected external link')
    return url


def page(url):
    if url in FIXTURES:
        body = FIXTURES[url].read_bytes()
    elif urlparse(url).hostname == 'eskisehir.bel.tr':
        # The municipality is not consistently reachable from the CI region.
        time.sleep(.45)
        body = download(url, 'eskisehir-minibus', 'eskisehir.bel.tr')
    else:
        time.sleep(.45)
        # The municipality's AAAA record serves a parking page (HTTP 404).
        family = ['-4'] if urlparse(url).hostname == 'mustafapasa.bel.tr' else []
        body = subprocess.check_output([
            'curl', *family, '--compressed', '--proto', '=https', '-fsSL', '--max-redirs', '3',
            '--retry', '2', '--retry-all-errors', '--connect-timeout', '10',
            '--max-time', '30', '--max-filesize', '20000000', url], timeout=102)
    try:
        html = body.decode('utf-8-sig')
    except UnicodeError:
        html = body.decode('cp1254')
    return BeautifulSoup(html, 'html.parser')


def text(el):
    return ' '.join(el.get_text(' ', strip=True).split())


def slug(s):
    s = s.translate(str.maketrans('İıçÇöÖşŞğĞüÜâÂ', 'iiccoossgguuaa'))
    return re.sub('[^a-z0-9]+', '-', s.lower()).strip('-')


def line(name, url, publisher, kind='Minibüs', key=None, **extra):
    return dict(name=name, url=url, publisher=publisher, kind=kind, slug=slug(key or name), **extra)


def table(el):
    def cell(c):
        value = re.sub(r'(?<=\d);(?=\d)', ':', text(c))
        return [value, int(c.get('colspan', 1)), int(c.get('rowspan', 1))]
    rows = [[cell(c) for c in tr.select('td,th')] for tr in el.select('tr')]
    require(len(rows) >= 2 and re.search(r'\d', text(el)), 'Missing timetable')
    return rows


def point(pair):
    x, y = pair[:2]
    require(25 < x < 46 and 35 < y < 43, 'Invalid coordinate')
    return [round(x, 5), round(y, 5)]


def sakarya():
    for category, kind in [('minibus', 'Minibüs'), ('taksi-dolmus', 'Taksi dolmuş')]:
        root = 'https://ulasim.sakarya.bel.tr/ulasim/' + category
        for a in page(root).select(f'a[href^="/ulasim/{category}/"]'):
            url = link(root, a['href'])
            state = json.loads(page(url).select_one('#ng-state').text)
            item = next(d['b'] for d in state.values() if isinstance(d, dict)
                        and isinstance(d.get('b'), dict) and 'routes' in d['b'])
            routes = []
            for r in item['routes']:
                paths = [[point(xy) for xy in segment] for segment in r['routeGeometry']['coordinates']]
                stops = []
                for stop in sorted(r['busStops'] or [], key=lambda s: s['order']):
                    x, y = point(stop['busStopGeometry']['coordinates'])
                    stops.append(dict(name=stop['name'], lng=x, lat=y))
                require(any(len(path) > 1 for path in paths), 'Missing geometry')
                routes.append(dict(label=r['routeName'], paths=paths, stops=stops))
            require(routes, url)
            code = item['lineNumber']
            yield line(f"{code} · {item['lineName']}", url, 'Sakarya Büyükşehir Belediyesi',
                       kind, code, routes=routes,
                       fares=url.replace('/ulasim/', '/ulasim/ucret-tarifeleri/'))


def afyon():
    prefix = '/ulasim/minibus-guzergah-ve-hat-bilgileri'
    root = 'https://www.afyon.bel.tr' + prefix
    for a in page(root).select(f'a[href^="{prefix}/"]'):
        group = link(root, a['href'])
        doc = page(group)
        name = text(doc.select('h1')[-1])
        children = dict.fromkeys(link(root, b['href']) for b in doc.select(f'a[href^="{a["href"]}/"]'))
        for url in children or [group]:
            detail = page(url) if children else doc
            title = name + (' · ' + text(detail.select('h1')[-1]) if children else '')
            body = detail.select_one('article .prose')
            tables = [table(t.extract()) for t in body.select('table')]
            notes = [text(p) for p in body.select('p,li') if text(p)]
            require(sum(map(len, notes)) > 50, url)
            yield line(title, url, 'Afyonkarahisar Belediyesi',
                       key=url.split(prefix)[-1], notes=notes, tables=tables)


def eskisehir():
    root = 'https://eskisehir.bel.tr/minibus-guzergahlari'
    for select, kind in zip(page(root).select('select'), ['Minibüs', 'Taksi dolmuş'], strict=True):
        for option in select.select('option[value]'):
            url = link(root, option['value'])
            doc = page(url)
            notes = [text(el) for el in doc.select('.guzergah-body')]
            maps = [link(root, el['src']) for el in doc.select('img.hat-resmi[src]')]
            require(len(notes) in (1, 2) and all(notes) and maps, url)
            labels = ['Gidiş', 'Dönüş'] if len(notes) == 2 else ['Gidiş ve dönüş']
            key = parse_qs(urlparse(url).query)['hat_id'][0]
            yield line(text(option), url, 'Eskişehir Büyükşehir Belediyesi', kind, 'hat-' + key,
                       notes=[label + ' · ' + n for label, n in zip(labels, notes)], maps=maps)


def regional(city):
    # Use the same validated source as the bus directory, including its original date.
    folder = os.environ.get('HU_REGIONAL_DIR')
    body = ((Path(folder) / f'{city}.json.gz').read_bytes() if folder else
            subprocess.check_output(['git', 'show', f'origin/regional-data:{city}.json.gz']))
    data = json.loads(gzip.decompress(body))
    for item in data['groups'][0]['items']:
        name = ' '.join(item['name'].split())
        if city == 'rize' and 'DOLMUŞ' in name:
            yield line(name, item['url'], 'Rize Belediyesi', 'Dolmuş',
                       blocks=item.get('blocks', []), listing=not item.get('blocks'), checked=data['checked'])
        if city == 'adiyaman' and 'Minibüs' in name:
            routes = [dict(label=d['label'], stops=d['points'], paths=[]) for d in item['directions']]
            require(any(r['stops'] for r in routes), name)
            yield line(name, item['url'], 'Adıyaman Belediyesi', routes=routes, checked=data['checked'])

def nevsehir():
    root = 'https://www.urgupdolmus.com/'
    links = {link(root, a['href']): text(a) for a in page(root).select('a[href*="/sefer/"]') if text(a)}
    for url, name in links.items():
        tables = [table(t) for t in page(url).select('table.wpDataTable')]
        require(tables, url)
        yield line('Ürgüp · ' + name, url, 'Ürgüp Dolmuş', 'Dolmuş', tables=tables,
                   fares='https://urgupdolmus.com/tarife/')
    url = 'https://mustafapasa.bel.tr/tr/mustafapasa/otobus-saatleri'
    notes = [text(box) for box in page(url).select('.hz-info-box') if 'Ürgüp Kalkış' in text(box)]
    require(len(notes) == 3, url)
    yield line('Mustafapaşa – Ürgüp', url, 'Mustafapaşa Belediyesi', 'Dolmuş', notes=notes)


def bursa():
    url = 'https://iznik.bel.tr/tr/sayfa/iznik-minibus-saatleri'
    doc = page(url)
    pairs = {}
    for card in doc.select('.im-route'):
        title = text(card.select_one('.im-route-name'))
        key = tuple(sorted(title.split(' - ')))
        blocks = pairs.setdefault(key, [])
        rows = [text(p) for p in card.select('.im-note')]
        for schedule in card.select('.im-day-content') or [card]:
            times = ' · '.join(text(t) for t in schedule.select('.im-times time'))
            require(times, title)
            rows.append(text(schedule.select_one('.im-schedule-meta strong')) + ' · ' + times)
        blocks.append(dict(title=title, rows=rows))
    for blocks in pairs.values():
        require(len(blocks) == 2, url)
        yield line(blocks[0]['title'], url, 'İznik Belediyesi', blocks=blocks)
    url = 'https://orhaneli.bel.tr/sayfa/ulasim'
    t = next(t for t in page(url).select('table') if 'MİNİBÜS' in text(t))
    yield line('Orhaneli – Bursa', url, 'Orhaneli Belediyesi', tables=[table(t)])


def bilecik():
    url = 'https://sogut.bel.tr/sehir-ici-dolmus-guzergahlari/'
    groups = {}
    for p in page(url).select('.spnc-entry-content p'):
        value = text(p)
        if value.startswith(('Not:', 'İrtibat')):
            break
        match = re.match(r'(\d+)\. Güzergah', value)
        if match:
            notes = groups.setdefault(match[1], [])
            notes.append(value.split(':', 1)[-1].strip())
        elif groups:
            notes[-1] += ' ' + value
    for n, notes in groups.items():
        yield line(f'Söğüt · {n}. Güzergâh', url, 'Söğüt Belediyesi', 'Dolmuş', notes=notes)


def yalova():
    url = 'https://www.esenkoy.bel.tr/public/haberler/esenkoy-yalova-minibus-seferleri'
    content = text(page(url).select_one('.page-content__description'))
    notes = content.split('İrtibat')[0].strip(' -').split(' - ')
    require('2026-2027' in content and len(re.findall(r'\d\d:\d\d', content)) >= 18, url)
    yield line('Esenköy – Yalova', url, 'Esenköy Belediyesi', notes=notes, season='2026–2027 Sonbahar / Kış')


def samsun():
    url = 'https://www.samsunsoforlerodasi.org.tr/icerik/hat-ve-duraklarimiz'
    for td in page(url).select('table tr td:first-child'):
        name = text(td)
        if re.search(r'MİNİBÜS|MİN\.|DOLMUŞ TAKSİ', name):
            yield line(name, url, 'Samsun Şoförler ve Otomobilciler Odası',
                       'Taksi dolmuş' if 'TAKSİ' in name else 'Minibüs', listing=True)


def konya():
    url = 'https://www.konyadolmus.com/dolmus-saatleri'
    for a in page(url).select('tr th a[href^="/hatlar/"]'):
        last, first, frequency = [text(c) for c in a.find_parent('tr').select('td')]
        require(all((first, last, frequency)), text(a))
        yield line(text(a), link(url, a['href']), 'Konya Dolmuş (bağımsız kaynak)', 'Dolmuş',
                   blocks=[dict(title='Yaklaşık çalışma saatleri', rows=[
                       'İlk sefer · ' + first, 'Son sefer · ' + last, 'Sefer sıklığı · ' + frequency])],
                   schedule=url)


SOURCES = {
    'sakarya': (sakarya, 76), 'afyonkarahisar': (afyon, 27), 'eskisehir': (eskisehir, 38),
    'rize': (lambda: regional('rize'), 16), 'nevsehir': (nevsehir, 11),
    'adiyaman': (lambda: regional('adiyaman'), 5), 'konya': (konya, 26),
    'bursa': (bursa, 7), 'bilecik': (bilecik, 4), 'yalova': (yalova, 1), 'samsun': (samsun, 15)
}


def refresh(city):
    loader, minimum = SOURCES[city]
    path = OUT / f'{city}.json.gz'
    lines = list(loader())
    keys = [x['slug'] for x in lines]
    require(len(lines) >= minimum, f'{len(lines)} < {minimum}')
    require(all(keys) and len(set(keys)) == len(keys), 'Invalid slugs: ' + str([k for k in keys if keys.count(k) > 1]))
    require(all(x['name'] and x['url'].startswith('https://') for x in lines), 'Invalid record')
    checked = lines[0].get('checked', TODAY)
    if path.exists():
        old = json.loads(gzip.decompress(path.read_bytes()))
        require(checked >= old['checked'] and len(lines) >= .9 * len(old['lines']), 'Older or incomplete source')
        for field in ['routes', 'tables', 'blocks', 'maps', 'notes']:
            require(sum(bool(x.get(field)) for x in lines) >=
                    .9 * sum(bool(x.get(field)) for x in old['lines']), 'Lost ' + field)
    raw = json.dumps(dict(city=city, checked=checked, lines=lines),
                     separators=(',', ':'), ensure_ascii=False).encode()
    compressed = gzip.compress(raw, mtime=0)
    require(len(raw) < 24000000 and len(compressed) < 1450000, 'Snapshot too large')
    temp = path.with_suffix('.tmp')
    temp.write_bytes(compressed)
    temp.replace(path)
    print(f'{city}: validated {len(lines)} lines, {len(compressed)} bytes, checked {checked}')


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    failed = False
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        tasks = {pool.submit(refresh, city): city for city in sys.argv[1:] or SOURCES}
        for task in concurrent.futures.as_completed(tasks):
            try:
                task.result()
            except Exception as exc:
                print(f"::error::{tasks[task]}: retained previous file: {type(exc).__name__}: {exc}")
                failed = True
    sys.exit(int(failed))
