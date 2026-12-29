"""Rebuild each municipality independently. A bad or partial source keeps the previous file."""
import csv
import gzip
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlparse
from xml.etree import ElementTree as ET

OUT = Path(os.environ.get('HU_REGIONAL_DIR') or Path(__file__).resolve().parents[2] / 'src/data/regional')
CACHE = Path(os.environ['REGIONAL_INPUT']) if os.getenv('REGIONAL_INPUT') else None
COMMUNITY = 'antalya mugla mardin erzurum duzce ordu kastamonu burdur osmaniye safranbolu canakkale kirklareli tokat nigde civril eregli'.split()
ROOT = 'https://ulasav.csb.gov.tr/dataset/'
KBB = 'veri.kocaeli.bel.tr'
FAILURES = []
MIRRORS = set(json.loads((Path(__file__).resolve().parents[2] /
    'wordpress/plugins/hizliulasim-regional/resources.json').read_bytes()).values())
CURL = str(Path(os.environ['SystemRoot']) / 'System32/curl.exe') if os.name=='nt' else 'curl'


def download(url, name, host):
    if urlparse(url).hostname != host or not url.startswith('https://'):
        raise ValueError('unexpected download host')
    if CACHE:
        return (CACHE / name).read_bytes()
    def fetch(target, attempts=1):
        # curl does not normally retry TLS handshakes and connection resets.
        retry = ['--retry-all-errors', '--retry-delay', '3'] if attempts else []
        return subprocess.check_output([CURL, '-fsS', '--compressed', *retry, '--connect-timeout', '9',
            '--max-time', '15' if host=='www.kayseriulasim.com' else '155', '--retry', str(attempts), '--max-filesize', '150000000', target])

    # Some municipal hosts serve only requests from Turkey. The CMS implements
    # a closed list of public resources and verifies TLS on every download.
    if url in MIRRORS and host != 'acikveri.denizli.bel.tr':
        key = hashlib.sha256(url.encode()).hexdigest()
        try:
            raw = fetch('https://cms.hizliulasim.com/wp-json/hizliulasim/v1/regional-file/'+key,0)
            result = gzip.decompress(raw)
            if result.startswith(b'\x1f\x8b'):
                result = gzip.decompress(result)
            return result
        except (subprocess.CalledProcessError,OSError,EOFError):
            print(name, 'CMS cache miss, checking municipality')
    attempts = 3 if host in ('www.burulas.com.tr','acikveri.canakkale.bel.tr') else 1
    return fetch(url,0 if host=='ulasav.csb.gov.tr' else attempts)


def publish(key, record, counts, minima):
    file = OUT / (key + '.json.gz')
    previous = json.loads(gzip.decompress(file.read_bytes())) if file.exists() else {}
    for name, minimum in minima.items():
        if counts[name] < max(minimum, previous.get('counts', {}).get(name, 0)*0.8):
            raise ValueError('incomplete ' + name + ': ' + str(counts[name]))
    record['counts'] = counts
    if record == previous:
        print(key, 'unchanged', counts)
        return
    encoded = json.dumps(record, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    with tempfile.NamedTemporaryFile(dir=OUT, delete=False) as tmp:
        tmp.write(gzip.compress(encoded, compresslevel=7, mtime=0))
    os.replace(tmp.name, file)
    print(key, 'updated', counts)


def point(name, lat, lng, detail=''):
    lat, lng = round(float(lat), 6), round(float(lng), 6)
    if not (35 < lat < 43 and 25 < lng < 46):
        raise ValueError('invalid coordinate')
    return dict(name=' '.join(name.split()), lat=lat, lng=lng, detail=detail.strip())


def tables(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if sum(i.file_size for i in z.infolist()) > 15_000_000:
            raise ValueError('unexpected workbook size')
        shared = [''.join(i.itertext()) for i in ET.fromstring(z.read('xl/sharedStrings.xml'))]
        for name in sorted(z.namelist()):
            if re.fullmatch(r'xl/worksheets/sheet\d+.xml', name):
                for row in ET.fromstring(z.read(name)).findall('.//{*}row'):
                    values = []
                    for cell in row.findall('{*}c'):
                        value = cell.findtext('{*}v', '')
                        values.append(shared[int(value)] if cell.get('t') == 's' and value else value)
                    if any(values):
                        yield values


def kocaeli_files(slug, filename):
    # ULASAV catalogs use persistent municipality attachment URLs. Keep a fallback
    # when the national catalog is down but the municipality is still available.
    cached = json.loads(Path(__file__).with_name('regional-links.json').read_text(encoding='utf8'))[filename]
    try:
        page = download(ROOT + slug, filename + '.html', 'ulasav.csb.gov.tr').decode()
        urls = re.findall(r'href="(https://veri\.kocaeli\.bel\.tr/api/public/[^"]+/download/[^"]+)"', page)
        return re.search(r'data-datetime="(\d{4}-\d\d-\d\d)', page)[1], {url.rsplit('.',1)[-1] if filename != 'koGT' else url.rsplit('/',1)[-1]:url for url in urls} or cached['urls']
    except (subprocess.CalledProcessError, TypeError):
        return cached['date'], cached['urls']


def kocaeli():
    date, urls = kocaeli_files('41-toplu-ulasim-gtfs-verisi','koGT')

    def rows(k):
        data = download(urls[k+'.txt'], ('complete-' if k == 'stop_times' else 'official-')+k+'.txt', KBB)
        return csv.DictReader(io.TextIOWrapper(io.BytesIO(data), encoding='utf-8-sig'))

    stops = {r['stop_id']: point(r['stop_name'],r['stop_lat'],r['stop_lon'],r['stop_id']) for r in rows('stops')}
    routes = {r['route_id']:r for r in rows('routes')}
    days = {r['service_id']:[i for i,d in enumerate(['monday','saturday','sunday']) if r[d]=='1'] for r in rows('calendar')}
    trips = {t['trip_id']:(t['route_id'], t['direction_id'],t['shape_id'],t['service_id']) for t in rows('trips')}
    shapes = defaultdict(list)
    for r in rows('shapes'):
        p = point('',r['shape_pt_lat'],r['shape_pt_lon'])
        shapes[r['shape_id']].append((int(r['shape_pt_sequence']), [p['lng'],p['lat']]))
    # Read 2.4 million stop times once. Group identical stopping patterns so
    # different branches never share a terminal's displayed departures.
    patterns = defaultdict(lambda:defaultdict(lambda:[set(),set(),set()]))
    pending = defaultdict(list)
    for r in rows('stop_times'):
        tid, sid = r['trip_id'],r['stop_id']
        if sid not in stops or tid not in trips:
            raise ValueError('unresolved stop time')
        pending[tid].append((int(r['stop_sequence']),sid,r['departure_time'][:5]))
    if len(pending) != len(trips):
        raise ValueError('missing trips')
    while pending:
        tid, seq = pending.popitem()
        rid,direction,shape,service = trips[tid]
        seq.sort()
        ids = tuple(v[1] for v in seq)
        week = patterns[rid][(direction,shape,ids)]
        clock = seq[0][2]
        if not clock:
            continue
        if not re.fullmatch(r'\d\d:[0-5]\d',clock):
            raise ValueError('departure time')
        for day in days[service]:
            week[day].add(clock)
    lines = []
    used = set()
    for rid, route in routes.items():
        code = route['route_short_name']
        slug = code.lower().replace('ç','c').replace('ü','u').replace('.','-')
        if slug in used:
            slug += '-'+rid
        if not re.fullmatch('[a-z0-9-]+',slug) or slug in used:
            raise ValueError('ambiguous route ' + code)
        used.add(slug)
        directions = []
        for (d,shape,ids),week in sorted(patterns[rid].items()):
            if not ids:
                continue
            directions.append(dict(direction=d,ids=ids,shape=shape,week=[sorted(x) for x in week]))
        if not directions:
            raise ValueError('no route data for '+rid)
        lines.append(dict(code=code,slug=slug,name=route['route_long_name'],mode={'3':'Otobüs','0':'Tramvay','7':'Teleferik','4':'Vapur'}[route['route_type']],directions=directions))
    publish('kocaeli',dict(date=date,stops=stops,lines=lines,shapes={k:[v for _,v in sorted(s)] for k,s in shapes.items()}),
            dict(stops=len(stops),lines=len(lines),trips=len(trips),shapes=len(shapes)),dict(stops=7000,lines=350,trips=35000,shapes=500))


def amenities():
    date, urls = kocaeli_files('41-iskele-konum-ve-bilgileri-2026','koIsk')
    def dms(s):
        d,m,sec = map(float,re.findall(r'\d+(?:\.\d+)?',s))
        return d+m/60+sec/3600
    piers = [point(r[1],dms(r[3]),dms(r[4]),r[2]+' · '+r[5]) for r in tables(download(urls['xlsx'],'koIsk-data.xlsx',KBB)) if r[0].startswith('ISK-')]
    bike_date, urls = kocaeli_files('41-kobis-park-yerleri','koBike')
    bikes = []
    for f in json.loads(download(urls['json'],'koBike-data.json',KBB))['features']:
        x,y = f['geometry']['coordinates'][:2]
        bikes.append(point(f['properties']['adi'],y,x,f['properties']['adres']))
    publish('iskele',dict(date=date,bikeDate=bike_date,piers=piers,bikes=bikes),dict(piers=len(piers),bikes=len(bikes)),dict(piers=10,bikes=60))


def resource(city, slug, local, suffix, index=0):
    host = 'acikveri.' + city + '.bel.tr'
    base = 'https://' + host + '/api/3/action/package_show?id=' + slug
    if CACHE and city in ('kutahya','canakkale'):
        db = 'kutall.json' if city=='kutahya' else 'canakkale-check.json'
        info = next(x for x in json.loads((CACHE/db).read_bytes())['result']['results'] if x['name']==slug)
    else:
        info = json.loads(download(base,slug+'.json',host))['result']
    asset = [r for r in info['resources'] if r['url'].lower().endswith(suffix)][index]
    date = (asset.get('last_modified') or info['metadata_modified'])[:10]
    return date,download(asset['url'],local,host)


def canakkale():
    date, raw = resource('canakkale','toplu-tasima-duraklari','canstops.json','.json')
    card_date, cards = resource('canakkale','kent-kart-bayii-noktalari','cankart.json','.json')
    stops = [point(i['stopName'],i['lat'],i['lon'],str(i['stopId'])) for i in json.loads(raw)['busStopList']]
    # Leave out owner, terminal and contact fields.
    outlets = [point(i['title'] or 'Kent Kart',i['lat'],i['lng'],i['district']+' · '+i['address']) for i in json.loads(cards)['kioskList']]
    publish('canakkale',dict(date=date,cardDate=card_date,stops=stops,cards=outlets),
            dict(stops=len(stops),cards=len(outlets)),dict(stops=300,cards=45))


def kml(raw, tag):
    # Denizli exports xsi:schemaLocation without its namespace declaration.
    raw = re.sub(rb'\s+xsi:schemaLocation="[^"]*"',b'',raw)
    seen = set()
    result = []
    for item in ET.fromstring(raw).iterfind('.//{*}Placemark'):
        name = (item.findtext('{*}name') or '').strip()
        if re.search('[ÃÄÅ]',name):
            try:
                name = name.encode('cp1252').decode('utf8')
            except UnicodeError:
                pass
        for c in item.iterfind('.//{*}'+tag+'/{*}coordinates'):
            coords = []
            for pos in c.text.split():
                lng,lat = map(float,pos.split(',')[:2])
                if 25<lng<46 and 35<lat<43:
                    coords.append((round(lng,6),round(lat,6)))
            key = name,tuple(coords)
            if not coords or key in seen:
                continue
            seen.add(key)
            if tag=='Point':
                result.append(point(name or 'Durak',coords[0][1],coords[0][0]))
            elif len(coords)>1:
                result.append(dict(name=name or 'Güzergâh',path=coords))
    return result


def denizli():
    slug='denizli-otobus-kart-dolum-yerleri'
    date, raw=resource('denizli',slug,slug+'-2.kml','.kml')
    cards=kml(raw,'Point')
    publish('denizli',dict(date=date,cards=cards),dict(cards=len(cards)),dict(cards=60))


def kutahya():
    date, raw=resource('kutahya','kutahya-belediyesi-otobus-durak-yerleri','kutdur.kml','.kml')
    route_date, routes=resource('kutahya','kutahya-belediyesi-otobus-guzergahlari','kuthat.kml','.kml')
    stops=kml(raw,'Point')
    paths=kml(routes,'LineString')
    publish('kutahya',dict(date=date,routeDate=route_date,stops=stops,paths=paths),
            dict(stops=len(stops),paths=len(paths)),dict(stops=280,paths=35))


def balikesir():
    slug='balikesir-toplu-tasima-guzergahlar-ve-durak-konumlari'
    sources=[resource('balikesir',slug,slug+'-'+str(i)+'.kml','.kml',i) for i in range(2)]
    stops=kml(max(sources,key=lambda x:x[1].count(b'<Point'))[1],'Point')
    paths=kml(max(sources,key=lambda x:x[1].count(b'<LineString'))[1],'LineString')
    publish('balikesir',dict(date=min(i[0] for i in sources),stops=stops,paths=paths),
            dict(stops=len(stops),paths=len(paths)),dict(stops=2100,paths=550))


def balkart():
    slug='btt-balkart-dolum-noktalari'
    addresses=[]
    for i,title in enumerate(['Bayi','Kiosk','Kişiselleştirme']):
        date, data=resource('balikesir',slug,slug+'-'+str(i)+'.xlsx','.xlsx',i)
        for row in list(tables(data))[1:]:
            if len(row)>=3 and row[1] and row[2]:
                addresses.append(dict(name=row[1].strip(),detail=title+' · '+row[0]+' · '+row[2].strip()))
    publish('balkart',dict(date=date,addresses=addresses),dict(cards=len(addresses)),dict(cards=150))


def parking():
    data={}
    for key,slug,idx in [('parking','otopark-konum-verileri',0),('taxi','taksi-durak-konumlari',1)]:
        date,raw=resource('balikesir',slug,slug+'-'+str(idx)+'.xlsx','.xlsx')
        data[key]=[point(row[0],row[2],row[3],row[1]) for row in list(tables(raw))[1:] if len(row)>=4 and all(row[:4])]
        data[key+'Date']=date
    publish('balpark',data,{k:len(data[k]) for k in ['taxi','parking']},dict(taxi=150,parking=320))


def calendars(cities=COMMUNITY):
    # Only dates are stored for community feeds. The browser reads the publisher's
    # route viewer files directly, without republishing third-party databases.
    dest=OUT/'calendars.json'
    calendar=json.loads(dest.read_text()) if dest.exists() else {}
    for city in cities:
        try:
            url='https://egezenn.github.io/kk-gtfs/data/'+city+'.zip'
            with zipfile.ZipFile(io.BytesIO(download(url,'v-'+city+'.zip','egezenn.github.io'))) as z:
                if z.getinfo('calendar.txt').file_size > 1_000_000 or not z.getinfo('trips.txt').file_size:
                    raise ValueError('invalid calendar')
                rows=list(csv.DictReader(io.TextIOWrapper(z.open('calendar.txt'),encoding='utf-8-sig')))
                start=max(i['start_date'] for i in rows)
                end=min(i['end_date'] for i in rows)
                if not re.fullmatch(r'\d{16}',start+end) or end<start or end<calendar.get(city,{}).get('end',''):
                    raise ValueError('invalid validity dates')
                # A single weekend/all-week service is exported by the viewer
                # under just one day. Share it only for identical service sets.
                days = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday']
                ids = [{r['service_id'] for r in rows if r[day]=='1'} for day in days]
                if not all(ids) or any(s != ids[0] for s in ids[1:5]):
                    raise ValueError('unsupported weekday split')
                calendar[city]=dict(start=start,end=end,sharedWeekend=ids[5]==ids[6],daily=ids[0]==ids[5]==ids[6])
        except Exception as ex:
            print('::warning::'+city+': '+str(ex))
            FAILURES.append(city)
    dest.write_text(json.dumps(calendar,sort_keys=True,indent=2)+'\n',encoding='utf8')
    print('calendars',len(calendar))


DATASETS = {'kocaeli': kocaeli, 'iskele': amenities, 'canakkale': canakkale,
            'balikesir': balikesir, 'balkart': balkart, 'balpark': parking,
            'denizli': denizli, 'kutahya': kutahya}

if __name__=='__main__':
    OUT.mkdir(exist_ok=True)
    for task in [*DATASETS.values(), calendars]:
        if sys.argv[1:] and task.__name__ not in sys.argv[1:]:
            continue
        try:
            task()
        except Exception as exc:
            print('::warning::'+task.__name__+': '+str(exc))
            FAILURES.append(task.__name__)
    if FAILURES:
        sys.exit('Retained previous data for '+', '.join(FAILURES))

