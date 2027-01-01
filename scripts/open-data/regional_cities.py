"""Public passenger pages. One job per operator, daily and sequential per host."""
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit

from bs4 import BeautifulSoup
from regional import CURL, point, publish, download, MIRRORS, OUT
from regional_extra import TODAY, item

CACHE = Path(os.environ['PASSENGER_CACHE']) if os.getenv('PASSENGER_CACHE') else None


def fetch(url, host):
    if not url.startswith('https://') or urlsplit(url).netloc != host or '\\' in url:
        raise ValueError('unexpected operator URL')
    url = quote(url.split('#')[0],safe=':/?&=%-_.()')
    file = CACHE / hashlib.sha256(url.encode()).hexdigest() if CACHE else None
    if file and file.exists():
        return file.read_bytes()
    if host=='aydin.bel.tr' and url in MIRRORS:
        time.sleep(0.35)
        return download(url,'aydin-'+url.rsplit('/',1)[-1],host)
    time.sleep(0.30)
    data = subprocess.check_output([CURL,'--compressed','-fsS','--max-time','32','--connect-timeout','10',
                                   '--max-filesize','16000000','--retry','1','--retry-all-errors',url])
    if file and len(data)>30:
        file.write_bytes(data)
    return data


def page(url,host):
    return BeautifulSoup(fetch(url,host).decode('utf-8-sig'),'html.parser')


def text(el):
    return ' '.join(el.stripped_strings).strip() if el else ''


def section(title, rows):
    return dict(title=title,rows=[r for r in rows if r])


def tables(soup):
    result = []
    for table in soup.select('table'):
        rows = []
        for tr in table.select('tr'):
            cells = []
            for td in tr.find_all(['td','th'],recursive=False):
                val = text(td)
                if re.search(r'color:\s*(?:#ff0000|red)\b',str(td),re.I) and val and soup.select_one('[data-map]'):
                    val += ' (nöbet)'
                cells.append(dict(value=val,col=int(td.get('colspan') or 1),row=int(td.get('rowspan') or 1)))
            if any(c['value'] for c in cells):
                rows.append(cells)
        if rows and any(re.search(r'\d[.:]\d\d',c['value']) for r in rows for c in r):
            h = table.find_previous(['h2','h3','h4','h5','strong'])
            result.append(dict(title=text(h)[:125] or 'Sefer saatleri',table=rows,rows=[]))
    return result


def group(city,publisher,source,groups):
    sections,counts,limits = [],{},{}
    path = OUT / (city+'.json.gz')
    prior = json.loads(gzip.decompress(path.read_bytes())) if path.exists() else {}
    known = {r['id']: r for g in prior.get('groups', []) for r in g['items'] if 'id' in r}
    for key,label,rows,minimum in groups:
        if not rows:
            raise ValueError('Empty '+key)
        counts[key] = len(rows)
        limits[key] = minimum
        errors = 0
        for r in rows:
            uid = r['name'].split(' · ',1)[0] if city=='mersin' else hashlib.sha256((key+r['url']+r['name']).encode()).hexdigest()[:16]
            if r.pop('_failed',False):
                errors += 1
                if uid in known:
                    old = known[uid]
                    for field in ('blocks','directions'):
                        if old.get(field):
                            r[field] = old[field]
                    r['previousCheck'] = old.get('previousCheck') or prior['checked']
            if r.get('blocks') or r.get('directions'):
                r['id'] = uid
        if errors > len(rows)*0.2:
            raise ValueError('Too many failed details for '+key)
        total = sum('id' in r for r in rows)
        if total or minimum < 0:
            counts[key+'Details'] = total
            limits[key+'Details'] = max(1,-minimum)
        if minimum<0:
            limits[key] = -minimum
        sections.append(dict(label=label,items=rows))
    publish(city,dict(publisher=publisher,source=source,checked=TODAY,groups=sections),counts,limits)


def detail(row,loader):
    try:
        loader(row)
    except (subprocess.CalledProcessError,KeyError,ValueError,TypeError,AttributeError,IndexError) as ex:
        row['_failed'] = True
        print('Skipped detail',row['name'][:45],str(ex)[:95],flush=True)
    return row


def table_city(city):
    host,slug,operator,selector,minimum = {
        'usak':('www.usak.bel.tr','otobus-guzergahlari','Uşak Belediyesi','a.route-card',16),
        'bolu':('boluulasim.com','','Bolu Ulaşım','a[href*="boluulasim.com/"]',12),
        'isparta':('ispartahalkotobusleri.com','guzergahlar','Isparta Halk Otobüsleri','a[href*="/guzergah/"]',19),
        'aydin':('aydin.bel.tr','detail/6926','Aydın Büyükşehir Belediyesi','table tr a[href]',20)
    }[city]
    base = 'https://'+host+'/'+slug
    rows = {}
    def load(r):
        soup = page(r['url'],host)
        blocks = tables(soup)
        if city=='aydin':
            blocks = [b for b in blocks if any(':' in c['value'] for tr in b['table'] for c in tr)]
            for b in blocks:
                b['title']='Sefer saatleri'
        if city=='usak':
            el = soup.select_one('[data-map]')
            if el:
                data=json.loads(el['data-map'])
                points=[point(p['title'],p['lat'],p['lng']) for p in data['markers']]
                path=[[round(lng,6),round(lat,6)] for lat,lng in data['polyline'] if 35<lat<43 and 25<lng<46]
                if points:
                    r['directions']=[dict(label='Duraklar',points=points,path=path,week=[])]
        if city=='isparta':
            for block in blocks:
                block['title']='Sefer saatleri'
        if blocks:
            r['blocks']=blocks
    for a in page(base,host).select(selector):
        name = text(a).removesuffix('Detaylı Bilgi').strip()
        url = urljoin(base,a['href'].strip())
        if city=='bolu':
            if not re.match(r'^\d+',name):
                continue
            url = base+urlsplit(url).path.lstrip('/')
        if city=='aydin':
            name = ' · '.join(text(td) for td in a.find_parent('tr').select('td')[:2])
            url = url.replace('http://aydin.bel.tr/','https://aydin.bel.tr/')
        if urlsplit(url).netloc==host and name and url not in rows:
            rows[url]=detail(item(name,url),load)
    group(city,operator,base,[('lines','Hatlar',list(rows.values()),-minimum)])


def rize():
    host='www.rize.bel.tr'
    base='https://'+host+'/otobus-saatleri'
    rows=[]
    def load(r):
        d=json.loads(fetch('https://'+host+'/ajax/bus/detail/'+code,host))
        if str(d['busID'])!=code:
            raise ValueError('Unexpected Rize route')
        # The operator renders its field "monday" under the Sunday heading (#pzr).
        blocks=[]
        for key,label in [('weekdays','Hafta içi'),('saturday','Cumartesi'),('monday','Pazar')]:
            content=(d.get(key) or '').strip()
            if content:
                blocks.append(section(label,[line.strip() for line in content.splitlines()]))
        r['blocks']=blocks
    for a in page(base,host).select('option[value]'):
        code=a['value']
        if code.isdigit():
            rows.append(detail(item(text(a),base),load))
    group('rize','Rize Belediyesi',base,[('lines','Otobüs ve dolmuş',rows,-13)])


def siirt():
    host='durak.siirt.bel.tr'
    base='https://'+host+'/durak/'
    omit=json.loads(fetch(base+'hidden_routes.json',host))
    rows=[]
    def load(r):
        d=json.loads(fetch(base+'schedule_data.php?route='+slug,host))
        if d.get('success') and d.get('schedules'):
            r['blocks']=[section('Kalkış ve varış',[
                s['ilk_durak_saat']+' '+s['ilk_durak']+' → '+s['son_durak_saat']+' '+s['son_durak']+
                (' · Nöbet' if s.get('nobetci') else '') for s in d['schedules']])]
    for name in json.loads(fetch(base+'route_cache/routes_list.json',host))['routes']:
        if omit.get(name) or 'TEST' in name.upper():
            continue
        slug=re.sub('[^a-z0-9]+','-',unicodedata.normalize('NFD',name.replace('İ','I').lower().replace('ı','i')).encode('ascii','ignore').decode()).strip('-')
        rows.append(detail(item(name,base+'hatlar/route.html?route='+slug),load))
    group('siirt','Siirt Belediyesi',base+'hatlar/',[('lines','Hatlar',rows,-10)])


def nevsehir():
    host='belsis.nevsehir.bel.tr'
    base='https://'+host+'/otobus/hareket-saatleri'
    rows=[]
    for a in page(base,host).select('a[href*="hareket-saatleri/"]'):
        for direction in page(a['href'],host).select('a[href*="hareket-saatleri-hareket/"]'):
            url = direction['href']
            soup = page(url,host)
            blocks=tables(soup)
            rows.append(item(text(a)+' · '+text(direction),url,blocks=blocks))
    group('nevsehir','Nevşehir Belediyesi',base,[('lines','Hareket noktaları',rows,-6)])


def adiyaman():
    host='otobus.adiyaman.bel.tr'
    base='https://'+host+'/hatlar'
    rows=[]
    def load(r):
        soup=page(r['url'],host)
        stops=defaultdict(list)
        for s in soup.select('[data-stop-name][data-stop-lat]'):
            stops[s['data-stop-direction-name']].append(point(s['data-stop-name'],s['data-stop-lat'],s['data-stop-lng']))
        if stops:
            r['directions']=[dict(label=name,points=ls,path=[],week=[]) for name,ls in stops.items()]
        link=soup.select_one('a[href*="sefer-saatleri?line="]')
        if link:
            schedule=page(urljoin(base,link['href']),host)
            r['blocks']=[section(text(p.select_one('.ss-from b'))+' · '+TODAY,
                [t['data-t'] for t in p.select('[data-t]')]) for p in schedule.select('.ss-panel') if p.select_one('[data-t]')]
    for a in page(base,host).select('a.line-board__row'):
        rows.append(detail(item(text(a.select_one('.line-board__no'))+' · '+text(a.select_one('.line-board__name')),urljoin(base,a['href'])),load))
    group('adiyaman','Adıyaman Belediyesi',base,[('lines','Hatlar',rows,-9)])


TABLE_CITIES = ('usak', 'bolu', 'isparta', 'aydin')


def run(name):
    try:
        if name in TABLE_CITIES:
            table_city(name)
        else:
            TASKS[name]()
    except Exception as ex:
        print('::warning::'+name+': '+str(ex)[:240])
        return name



def malatya():
    host='motas.com.tr'
    base='https://'+host+'/ulasim/hatlar'
    rows=[]
    def load(r):
        s=fetch(r['url'],host).decode('utf8').replace('\\"','"')
        data=json.JSONDecoder().raw_decode(s.split('"route":',1)[1])[0]
        if data['slug']!=r['url'].split('/')[-1]:
            raise ValueError('Different route')
        directions=[]
        blocks=[]
        for key,label in [('departure','Gidiş'),('arrival','Dönüş')]:
            for day in data['schedules']:
                values=[t['time']+(' · '+t['note'] if t.get('note') else '') for t in day[key] if t.get('time')]
                if values:
                    blocks.append(section(label+' · '+day['day'],values))
            points=[point(p['name'],p['latitude'],p['longitude']) for p in data[key+'Stops']
                    if p.get('latitude') and p.get('longitude')]
            if points:
                directions.append(dict(label=label,points=points,week=[],path=[]))
        r.update(blocks=blocks,directions=directions)
    for a in page(base,host).select('a[href^="/ulasim/hatlar/"]'):
        if not a.h3 or 'Pasif' in text(a):
            continue
        rows.append(detail(item(text(a.span)+' · '+text(a.h3),urljoin(base,a['href'])),load))
    group('malatya','MOTAŞ',base,[('lines','Hatlar',rows,-78)])


def samsun_key(name):
    return re.sub(r'\s*-\s*', '-', ' '.join(name.split()))


def samsun_supplements(listed, previous, timetable):
    """Use a previous URL only when the live timetable still names that line."""
    pdfs = defaultdict(set)
    for card in timetable.select('.pdf-line-box'):
        title = card.select_one('h3')
        link = card.select_one('a[href*="/assets/uploaded/line_pdfs/"]')
        if not title or not link:
            continue
        for code in title.select('.line-code'):
            code.decompose()
        pdf = urljoin('https://samulas.com.tr/', link['href'])
        if re.fullmatch(r'https://samulas\.com\.tr/assets/uploaded/line_pdfs/[\w-]+\.pdf', pdf):
            pdfs[samsun_key(text(title))].add(pdf)
    names = {samsun_key(name) for name in listed.values()}
    for group_data in previous.get('groups', []):
        for old in group_data.get('items', []):
            name, url = old['name'], old['url']
            key = samsun_key(name)
            if key in names or url in listed or len(pdfs.get(key, ())) != 1:
                continue
            if not re.fullmatch(r'https://samulas\.com\.tr/otobus-detay/[0-9]+', url):
                continue
            names.add(key)
            yield name, url, next(iter(pdfs[key]))


def samsun():
    host='samulas.com.tr'
    base='https://'+host+'/'
    rows=[]
    def load(r, expected_pdf=None):
        raw=fetch(r['url'],host).decode('utf8')
        soup=BeautifulSoup(raw,'html.parser')
        if samsun_key(text(soup.h1)) != samsun_key(r['name']):
            raise ValueError('Different SAMULAS route')
        if expected_pdf and not any(urljoin(base,a['href']) == expected_pdf
                                    for a in soup.select('a[href*=".pdf"]')):
            raise ValueError('Different SAMULAS timetable')
        blocks=[]
        for key,day in [('haftaIci','Hafta içi'),('cumartesi','Cumartesi'),('pazar','Pazar')]:
            name=''
            for row in soup.select('#'+key+'Content .row.border'):
                if row.b:
                    name=text(row.b)
                else:
                    values=[text(v) for v in row.select('div') if re.match(r'^\d\d:\d\d',text(v))]
                    if values:
                        blocks.append(section(day+' · '+name,values))
        points=[point(name,lat,lng) for lat,lng,name in re.findall(
            r'(?m)^\s*var latLng = \[([\d.]+), ([\d.]+)\];[\s\S]{0,260}?title = "<b>[^:]+: ([^<]+)</b>"',raw)]
        if not points and not blocks:
            raise ValueError('Empty SAMULAS detail')
        if points:
            r['directions']=[dict(label='Duraklar',points=points,path=[],week=[])]
        r['blocks']=blocks
    number=1
    listed={}
    while number<=8:
        listing=json.loads(fetch(base+'api/v1/lines/list_v2?page='+str(number)+'&limit=100&line_id=',host))['data']
        for line in listing['data']:
            url=base+'otobus-detay/'+str(int(line['id']))
            listed[url]=line['text']
        if number>=listing['pagination']['totalPages']:
            break
        number+=1
    if not listed or len(listed) != int(listing['pagination']['total']):
        raise ValueError('Incomplete SAMULAS directory')
    for url,name in listed.items():
        rows.append(detail(item(name,url),load))
    # Ring services can disappear from list_v2 while still being published
    # separately. Re-read each timetable and its stops, never copy old times.
    path=OUT/'samsun.json.gz'
    if path.is_file():
        prior=json.loads(gzip.decompress(path.read_bytes()))
        if any(r['url'] not in listed for g in prior['groups'] for r in g['items']):
            timetable=page(base+'sefer-bilgilendirme',host)
            for name,url,pdf in samsun_supplements(listed, prior, timetable):
                r=item(name,url)
                load(r,pdf)
                rows.append(r)
    group('samsun','SAMULAŞ',base+'otobusler',[('lines','Otobüs hatları',rows,-60)])


def sakarya():
    host='ulasim.sakarya.bel.tr'
    base='https://'+host+'/ulasim/belediye?announcement=false'
    rows=[]
    def load(r):
        s=page(r['url'],host)
        directions=[]
        blocks=[]
        day=text(s.select_one('.days-option.active'))
        for script in s.select('script[type="application/json"]'):
            state=json.loads(script.string)
            for response in state.values():
                data=response.get('b') if isinstance(response,dict) else None
                if not isinstance(data,dict) or str(data.get('lineId'))!=r['url'].split('?')[0].split('-')[-1]:
                    continue
                for route in data.get('routes',[]):
                    points=[]
                    for stop in sorted(route['busStops'],key=lambda p:p['order']):
                        if stop.get('busStopGeometry'):
                            lng,lat=stop['busStopGeometry']['coordinates'][:2]
                            points.append(point(stop['name'],lat,lng))
                    path=[]
                    geom=route.get('routeGeometry') or {}
                    segments=geom.get('coordinates') or []
                    if geom.get('type')=='MultiLineString' and len(segments)==1:
                        path=[[round(x,5),round(y,5)] for x,y in segments[0]]
                    if points:
                        directions.append(dict(label=route['routeName'],points=points,path=path,week=[]))
                for schedule in data.get('schedules',[]):
                    departures=schedule['routeDetail']
                    if day and departures and len({p['dayParameterValueId'] for p in departures})==1:
                        blocks.append(section(schedule['routeName']+' · '+day,
                            [p['startTime'][:5]+(' · '+p['description'] if p.get('description') else '') for p in departures]))
        if day and not blocks:
            headers=[text(h) for h in s.select('p.title') if 'KALKIŞ' in text(h)]
            departures=re.findall(r'\b\d\d:\d\d\b',' '.join(text(t) for t in s.select('table')))
            if len(headers)==1 and departures:
                blocks=[section(headers[0]+' · '+day,departures)]
        r.update(blocks=blocks,directions=directions)
    for a in page(base,host).select('a.card[href^="/ulasim/belediye/"]'):
        rows.append(detail(item(text(a),urljoin(base,a['href'])),load))
    group('sakarya','Sakarya Büyükşehir Belediyesi · SAKUS',base,[('lines','Hatlar',rows,-29)])


def karabuk():
    host='www.karabuk.bel.tr'
    base='https://'+host+'/otobus-saatleri-default.asp'
    rows=[]
    files=[]
    def load(r):
        s=page(r['url'],host)
        blocks=[]
        vehicle=''
        for td in s.select('td'):
            if not td.b:
                continue
            if not td.a:
                vehicle=text(td.b)
            else:
                hours=[text(a) for a in td.select('a') if re.match(r'\d{1,2}:\d\d',text(a))]
                if hours:
                    blocks.append(section('Hafta içi · '+vehicle+' · '+text(td.b),hours))
        r['blocks']=blocks
    for a in page(base,host).select('a[href*="gid="]'):
        soup=page(urljoin(base,a['href']),host)
        for link in soup.select('a[href*="tasima-araclari"][href$=".pdf"]'):
            url=link['href'].replace('http://','https://')
            if urlsplit(url).netloc in (host,'karabuk.bel.tr'):
                files.append(item(text(link).split('İçin')[0].strip(),url,'PDF'))
        for link in soup.select('a[href*="hid="]'):
            if 'gid=1' in link['href']:
                rows.append(detail(item(text(link),urljoin(base,link['href'])),load))
    group('karabuk','Karabük Belediyesi',base,[('lines','Hafta içi',rows,-20),('docs','Günlük tarifeler',files,3)])



def gumushane():
    host='gumushane.bel.tr'
    base='https://'+host+'/sayfa/ulasim-hatlari'
    blocks=tables(page(base,host))
    rows=[item(b['title'],base,blocks=[b]) for b in blocks]
    group('gumushane','Gümüşhane Belediyesi',base,[('services','Seferler',rows,-3)])


def aksaray():
    host='saglik.bel.tr'
    base='https://'+host+'/Kurumsal/otobus-hareket-saatleri.html'
    blocks=tables(page(base,host))
    for b in blocks:
        b['title']='Sağlık kasabası ve Aksaray arası'
    group('aksaray','Sağlık Belediyesi',base,[('routes','Kasaba hattı',
        [item('Sağlık – Aksaray',base,blocks=blocks)],-1)])


def kilis():
    host='www.kilis.bel.tr'
    base='https://'+host+'/index.php/2022/03/01/dolmus-guzergahlari/'
    rows=[item(text(el),base,'2022 · Belediye arşivi') for el in page(base,host).select('h6') if 'GÜZERGAH' in text(el)]
    group('kilis','Kilis Belediyesi',base,[('routes','Güzergâh arşivi',rows,4)])


def pdf(url,host):
    from io import BytesIO
    from pypdf import PdfReader
    reader=PdfReader(BytesIO(fetch(url,host)))
    if len(reader.pages)>80:
        raise ValueError('Too many pages')
    return reader.pages


def karaman():
    host='karaman.bel.tr'
    url='https://karaman.bel.tr/upload/Dokumanlar/Otobus-Guzerg-hlari/HAREKET.pdf'
    rows=[]
    for p in pdf(url,host):
        for line in p.extract_text().splitlines():
            m=re.fullmatch(r'(\d+(?:-[A-Z])?) NOLU HAT ((?:\d\d:\d\d\s*)+)',line.strip())
            if m:
                rows.append(item(m[1]+' · Belediye otobüsü',url,blocks=[section('Hareket saatleri',m[2].split())]))
    group('karaman','Karaman Belediyesi',url,[('lines','Hatlar',rows,-10)])


def bilecik():
    host='bilecik.bel.tr'
    url='https://bilecik.bel.tr/sources/upload/minibus_saatleri.pdf'
    rows=[]
    for n,p in enumerate(pdf(url,host),1):
        raw=p.extract_text(extraction_mode='layout')
        if len(re.findall(r'\d\d:\d\d',raw))<4:
            continue
        label=' '.join(raw.split('DURAK HAREKET')[0].split())[:400]
        codes=list(dict.fromkeys(re.findall(r'\bH\d+\b',label)))
        title=' / '.join(codes[:3]) or 'Hareket saatleri'
        if len(codes)>1:
            title+=' · Günlere göre tarifeler'
        elif 'HAFTA SONU' in label:
            title+=' · '+('Hafta içi ve hafta sonu' if 'HAFTA İÇİ' in label else 'Hafta sonu')
        elif 'HAFTA İÇİ' in label:
            title+=' · Hafta içi'
        elif 'PAZARTESİ' in label:
            title+=' · Pazartesi'
        rows.append(item(title+' · Sayfa '+str(n),url+'#page='+str(n),'Belediyenin saat tablosu · PDF'))
    group('bilecik','Bilecik Belediyesi',url,[('docs','Minibüs tarifeleri',rows,9)])


def maras():
    host='www.kahramanmaras.bel.tr'
    url='https://'+host+'/toplu-tasima-guzergah-ve-saatleri'
    rows=[]
    for a in page(url,host).select('a[href*="toplu_tasima/"]'):
        link=urljoin(url,a['href'])
        if urlsplit(link).netloc==host and link.endswith('.pdf'):
            rows.append(item(text(a),link,'Sefer saatleri · PDF'))
    group('kahramanmaras','Kahramanmaraş Büyükşehir Belediyesi',url,[('docs','Sefer saatleri',rows,5)])


def edirne():
    host='ulasim.edirne.bel.tr'
    url='https://'+host+'/'
    rows=[]
    for a in page(url,host).select('a[href*="adminulasim.edirne.bel.tr/Upload/"]'):
        link=a['href']
        if urlsplit(link).netloc=='adminulasim.edirne.bel.tr' and link.endswith('.pdf') and 'Toplu Taşıma' in text(a):
            rows.append(item(text(a),link,'Ulaşım rehberi · PDF'))
    group('edirne','Edirne Belediyesi',url,[('docs','Güzergâhlar',rows,2)])


def mersin():
    base = 'https://ulasim.mersin.bel.tr/'
    def post(params, local):
        if CACHE and (CACHE/local).exists():
            return json.loads((CACHE/local).read_bytes())
        time.sleep(.32)
        raw = subprocess.check_output([CURL,'--compressed','-fsS','--max-time','15','--connect-timeout','6',
                                      '--max-filesize','1500000','--retry','1','--retry-all-errors',
                                      '-d',params,base+'ajax/bilgi.php'])
        return json.loads(raw)
    def mirror(key):
        time.sleep(.35)
        target = 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/regional-mersin/'+key
        raw = subprocess.check_output([CURL,'--compressed','-fsS','--max-time','24','--connect-timeout','7',
                                       '--max-filesize','1500000','--retry','1','--retry-all-errors',target])
        return json.loads(raw)
    routes = {}
    use_cms = not CACHE
    if use_cms:
        try:
            rows = mirror('lines')
            if not isinstance(rows,list) or len(rows)<195:
                raise ValueError('Incomplete Mersin index')
        except (subprocess.CalledProcessError,ValueError):
            use_cms = False
    if not use_cms:
        rows = post('aranan=TUM&tipi=hatbilgisi','mer-lines')
    for r in rows:
        code, side = r['hat_no'][0 if use_cms else '0'], r['hat_yon'][0 if use_cms else '0']
        if re.fullmatch('[A-Z0-9-]{1,14}',code) and side in ('G','D'):
            routes.setdefault(code,{})[side] = r
    def field(r,k):
        value = r.get(k) or {}
        return str((value[0] if isinstance(value,list) else value.get('0')) or '').strip()
    def fetch_direction(side, code):
        key = code+'-'+side
        if use_cms:
            pair = mirror(key)
            times, stops = pair['times'], pair['stops']
        else:
            times = post('hat_no='+key+'&tipi=tarifeler','mersin/'+key)
            stops = post('hatno='+key+'&tipi=hatdurak','mersin-stops/'+key)
        week = [[],[],[]]
        days = ['Haftaiçi','Cumartesi','Pazar']
        for event in times or []:
            day, value = field(event,'tarife_gun'), field(event,'saat')
            if day not in days or not re.fullmatch(r'\d\d:\d\d',value):
                continue
            status = (field(event,'baslik') or 'Değişiklik') if field(event,'durum')=='1' else ''
            note = ', '.join(filter(None,['Gecikmeli' if status=='Gec' else status,field(event,'aciklama'),
                                    'Takviye' if field(event,'tarife_turu')=='T' else '',field(event,'tarife_not')]))
            week[days.index(day)].append(value+(' ('+note+')' if note else ''))
        points = []
        for s in stops or []:
            try:
                points.append(point(field(s,'durak_adi'),field(s,'enlem'),field(s,'boylam'),field(s,'durak_no')))
            except ValueError:
                continue
        return dict(label='Gidiş' if side=='G' else 'Dönüş',points=points,path=[],week=week)
    def get_line(code):
        variants = routes[code]
        first = variants.get('G') or variants['D']
        row = item(code+' · '+field(first,'hat_adi'),base+'tarifeler',field(first,'bolge'))
        def load(row):
            row['directions']=[fetch_direction(side,code) for side in ('G','D') if side in variants]
            row['directions']=[d for d in row['directions'] if d['points'] or any(d['week'])]
        return detail(row,load)
    items = []
    with ThreadPoolExecutor(2 if use_cms else 1) as workers:
        codes = list(routes)
        for i in range(0,len(codes),6):
            items.extend(workers.map(get_line,codes[i:i+6]))
            if sum(bool(r.get('_failed')) for r in items) > 5:
                raise ValueError('Mersin service unavailable')
    if sum(any(d['week']) for r in items for d in r.get('directions',[])) < 210:
        raise ValueError('Incomplete Mersin schedules')
    group('mersin','Mersin Büyükşehir Belediyesi',base+'geneltarifeler',[('lines','Hatlar',items,-105)])


TASKS={'mersin':mersin,'karaman':karaman,'bilecik':bilecik,'kahramanmaras':maras,'edirne':edirne,
       'gumushane':gumushane,'aksaray':aksaray,'kilis':kilis,'malatya':malatya,'samsun':samsun,'sakarya':sakarya,'karabuk':karabuk,'rize':rize,'nevsehir':nevsehir,'siirt':siirt,'adiyaman':adiyaman}
if __name__=='__main__':
    with ThreadPoolExecutor(5) as pool:
        failed=list(filter(None,pool.map(run,sys.argv[1:] or list(TASKS)+list(TABLE_CITIES))))
    if failed:
        sys.exit('Retained last snapshots for '+', '.join(failed))
