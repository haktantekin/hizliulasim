"""Daily passenger information from the operators' own public directories."""
import html
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from urllib.parse import urljoin, urlparse

from regional import download, point, publish
from regional_details import sivas_lines, manulas, manisa_documents

TODAY = datetime.now(timezone(timedelta(hours=3))).date().isoformat()


def get(url, filename):
    return download(url, filename, urlparse(url).hostname).decode('utf-8-sig')


def clean(value):
    return ' '.join(html.unescape(re.sub('<[^>]+>', ' ', value)).split())


def anchors(page, base):
    for href, label in re.findall(r'<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)</a>', page, re.S | re.I):
        url = urljoin(base, html.unescape(href))
        if urlparse(url).netloc == urlparse(base).netloc and url.startswith('https://'):
            yield url, clean(label)


def item(name, url, detail='', **props):
    if not name or not url.startswith('https://') or '\\' in url:
        raise ValueError('Invalid directory item')
    return dict(name=name, url=url, detail=detail, **props)


def save(city, publisher, source, groups):
    sections, counts, minima = [], {}, {}
    for key, label, rows, minimum in groups:
        if not rows:
            raise ValueError('Empty ' + key)
        sections.append({'label': label, 'points' if 'lat' in rows[0] else 'items': rows})
        counts[key] = len(rows)
        minima[key] = minimum
    publish(city, dict(publisher=publisher, source=source, checked=TODAY, groups=sections), counts, minima)


def tekirdag():
    base = 'https://www.tekulas.com.tr/ulasim/'
    raw = get(base, 'teklist.html')
    lines = {}
    for code, name in re.findall(r'data-line-no="(\d+)" data-line-name="([^"]+)"', raw):
        lines[code] = item(clean(name), base + code + '/', id=code)
    save('tekirdag', 'TEKULAŞ', base, [('lines', 'Hatlar', list(lines.values()), 145)])


def trabzon():
    base = 'https://ulasim.trabzon.bel.tr/Web/'
    lines = []
    for url, name in anchors(get(base, 'trab.html'), base):
        match = re.fullmatch(r'/Web/Mobil\?hatIdler=(\d+)', url.removeprefix(base.removesuffix('/Web/')))
        if match:
            lines.append(item(name, url, id=match[1]))
    data = json.loads(get(base+'GetKartDolumNoktasiGeoJson', 'trkart.json'))
    cards = []
    for row in data['features']:
        lng, lat = row['geometry']['coordinates']
        props = row['properties']
        name = props['ad'] or props['aciklama'] or 'Kart dolum noktası'
        if not any((p['lat'], p['lng']) == (round(lat, 6), round(lng, 6)) for p in cards):
            cards.append(point(name, lat, lng))
    save('trabzon', 'Trabzon Büyükşehir Belediyesi · AKUS', base, [
        ('lines', 'Hatlar', lines, 95), ('cards', 'Dolum noktaları', cards, 62)])


def sivas():
    base = 'https://ulasim.sivas.bel.tr/'
    lines = [item(clean(code)+' · '+clean(name), base+path.lstrip('/'))
             for code, name, path in re.findall(
                 r'<h4 class="fw-bold text-primary">([^<]+)</h4>.*?<div class="fw-semibold">([^<]+)</div>.*?href="(/hat/[^"]+)"',
                 get(base, 'sivas.html'), re.S)]

    raw = get(base+'Akilli-Duraklar-Harita', 'sivmap.html')
    data, _ = json.JSONDecoder().raw_decode(raw[raw.index('[{"durakID"'):])
    stops = []
    for row in data:
        code = str(int(row['durakID']))
        if not (35 < float(row['durakLat']) < 43 and 25 < float(row['durakLng']) < 46):
            continue
        stops.append(dict(**point(row['durakAd'], row['durakLat'], row['durakLng'], 'Durak '+code),
                          url=base+'Akilli-Durak/'+code))
    sivas_lines(lines, get, clean, stops)
    cards = []
    for card in get(base+'Kentkart-Bayiler', 'sivkart.html').split('eczane-card h-100')[1:]:
        title = re.search(r'fw-bold text-danger">([^<]+)', card)
        coords = re.search(r'destination=([\d.]+),([\d.]+)', card)
        address = re.search(r'mt-2 small text-muted">([^<]+)', card)
        if title and coords:
            cards.append(point(clean(title[1]), *coords.groups(), clean(address[1]).lstrip('📍 ') if address else ''))
    url = base+'Havaliman-Servis-Saatleri'
    flights = []
    day = ''
    for entry in re.finditer(
            r'(Pazartesi|Salı|Çarşamba|Perşembe|Cuma(?:rtesi)?|Pazar)\b|(\S+) Üniversite (\d\d:\d\d) Terminal (\d\d:\d\d)',
            clean(get(url, 'sv2.html'))):
        if entry[1]:
            day = entry[1]
        elif day:
            flights.append(item(day+' · '+entry[2], url, 'Üniversite '+entry[3]+' · Terminal '+entry[4]))
    url = base+'Tren-Servis-Saatleri'
    trains = [item(time+' · '+name.strip(), url, mode.upper() if mode != 'Raybüs' else mode)
              for name, mode, time in re.findall(r'([^0-9]+?) (Tcdd|Yht|Raybüs) Saat (\d\d:\d\d)',
              clean(get(url, 'sv3.html')).split('Tren Servis Saatleri ')[-1])]
    save('sivas', 'Sivas Belediyesi', base, [
        ('lines', 'Hatlar', lines, 16), ('stops', 'Duraklar', stops, 600),
        ('cards', 'Kentkart', cards, 50), ('airport', 'Havalimanı servisi', flights, 14),
        ('trains', 'Tren saatleri', trains, 8)])


def manisa():
    base = 'https://www.manisa.bel.tr/'
    source = base+'t23_ulasim-dairesi-baskanligi.aspx?sayfa=icerik&sid=2027'
    lines = [item(name, url) for url, name in anchors(get(base+'s655_otobus-hatlar%C4%B1.aspx', 'manisa.html'), base)
             if name.startswith('(HAT ') and urlparse(url).path.startswith('/s')]
    files = []
    for section in get(source, 'manmore.html').split('<div class="divbaslik">')[1:]:
        group = clean(section.split('</div>')[0])
        for url, name in anchors(section.split('</ul>')[0], 'https://manisa.bel.tr/'):
            if re.fullmatch(r'/upload/teskilat/dosya/[\w.-]+\.(xlsx?|ods|pdf)', urlparse(url).path, re.I):
                files.append(item('Hat '+name if name.isdigit() else name, url,
                                  group+' · '+url.rsplit('.', 1)[-1].upper()))
    manisa_documents(files)
    save('manisa', 'Manisa Büyükşehir Belediyesi', source, manulas(get, item) + [
        ('lines', 'Merkez hatları', lines, 12), ('files', 'Sefer belgeleri', files, 115)])


def bursa():
    base = 'https://www.burulas.com.tr/'
    news = {url: item(name, url) for url, name in anchors(get(base, 'bursa.html'), base)
            if '/duyuru-detay/' in url and len(name)>5}
    url = base+'hizmetler/bursaray/bursaray/hareket-saatleri'
    rail = [item('BursaRay '+clean(name), url) for name in
            re.findall(r'<option value="\d+">(\(\d+\)[^<]+)', get(url, 'burrail.html'))]
    tram = get(base+'hizmetler/bursaray/burtram/hareket-saatleri/burtram-t1', 'burtram.html')
    rail.extend(item(name, url) for url, name in anchors(tram, base) if re.fullmatch(r'BurTram T\d+', name))
    save('bursa', 'BURULAŞ', base, [
        ('news', 'Duyurular', list(news.values()), 1), ('rail', 'Raylı sistem', rail, 4)])


def kayseri():
    base = 'https://www.kayseriulasim.com/'
    news = []
    for chunk in get(base+'tumduyurular', 'kayt.html').split('<div class="mb15"><a href="/duyuru/')[1:]:
        name = re.search(r'class="fw7 fs16">([^<]+)', chunk)
        if name:
            news.append(item(clean(name[1]), base+'duyuru/'+html.unescape(chunk.split('"')[0])))
    if not news:
        raise ValueError('No announcements from Kayseri Ulasim')
    url = base+'tr/altmenu/kart38-islem-noktalari'
    cards = [item(clean(name), url, clean(addr)+' · '+clean(hours)) for name, addr, hours in
             re.findall(r'<div [^>]*>([^<>]+)</div>\s*<div [^>]*>([^<>]+)</div>\s*</div>\s*<span [^>]*>\s*🕒\s*([^<]+)',
                        get(url, 'kaykart.html'))]
    parks = [point(clean(name), lat, lng, clean(addr)) for name, addr, lat, lng in re.findall(
        r'last-name siyah fs20">([^<]+)</div>\s*<div class="mt10">([^<]+)</div>.*?maps/dir//([\d.]+),([\d.]+)',
        get(base+'en-yakin-otopark-noktalari', 'kaypark.html'), re.S)]
    url = base+'tr/kayseri-ulasim/online-islemler/otopark-hizmet-saatleri'
    hours = []
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>', get(url, 'kaytar.html'), re.S):
        cells = [clean(s) for s in re.findall(r'<td\b[^>]*>(.*?)</td>', row, re.S)]
        if len(cells)==5 and 'facility-name' in row:
            hours.append(item(cells[1], url, ' · '.join(cells[2:])))
    save('kayseri', 'Kayseri Ulaşım', base, [
        ('news', 'Sefer değişiklikleri', news, 4), ('cards', 'Kart38', cards, 3),
        ('parks', 'Otoparklar', parks, 5), ('hours', 'Otopark saatleri', hours, 6)])


DATASETS = {fn.__name__: fn for fn in (tekirdag, trabzon, sivas, manisa, bursa, kayseri)}

if __name__ == '__main__':
    failures = []
    for task in DATASETS.values():
        if sys.argv[1:] and task.__name__ not in sys.argv[1:]:
            continue
        try:
            task()
        except Exception as error:
            print('::warning::'+task.__name__+': '+str(error))
            failures.append(task.__name__)
    if failures:
        sys.exit('Retained previous data for '+', '.join(failures))
