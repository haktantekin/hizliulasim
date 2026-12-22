"""Public passenger pages. One job per operator, daily and sequential per host."""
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
from regional import CURL, point, publish
from regional_extra import TODAY, item

CACHE = Path(os.environ['PASSENGER_CACHE']) if os.getenv('PASSENGER_CACHE') else None


def fetch(url, host):
    if not url.startswith('https://') or urlsplit(url).netloc != host or '\\' in url:
        raise ValueError('unexpected operator URL')
    url = quote(url.split('#')[0],safe=':/?&=%-_.()')
    file = CACHE / hashlib.sha256(url.encode()).hexdigest() if CACHE else None
    if file and file.exists():
        return file.read_bytes()
    time.sleep(0.30)
    data = subprocess.check_output([CURL,'--compressed','-fsS','--max-time','22','--connect-timeout','7',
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
    for key,label,rows,minimum in groups:
        if not rows:
            raise ValueError('Empty '+key)
        counts[key] = len(rows)
        limits[key] = minimum
        for i,r in enumerate(rows):
            if r.get('blocks') or r.get('directions'):
                r['id'] = hashlib.sha256((key+r['url']+r['name']).encode()).hexdigest()[:16]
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


def run(name):
    try:
        if name in ('usak','bolu','isparta','aydin'):
            table_city(name)
        else:
            TASKS[name]()
    except Exception as ex:
        print('::warning::'+name+': '+str(ex)[:240])
        return name


TASKS={'rize':rize,'nevsehir':nevsehir,'siirt':siirt,'adiyaman':adiyaman}
if __name__=='__main__':
    with ThreadPoolExecutor(5) as pool:
        failed=list(filter(None,pool.map(run,sys.argv[1:] or list(TASKS)+['usak','bolu','isparta','aydin'])))
    if failed:
        sys.exit('Retained last snapshots for '+', '.join(failed))
