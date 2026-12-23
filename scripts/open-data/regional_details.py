"""Operator details. The time columns and stop variants are independent in Sivas."""
import json
import re
from collections import defaultdict
from urllib.parse import urlsplit

from regional import point, download


def manisa_documents(files):
    """Only the municipality's own published bus schedules, never duty rosters."""
    import datetime
    import io
    import zipfile
    from openpyxl import load_workbook

    for entry in files:
        match = re.fullmatch(r'(\d+)\.HAT MANİSA BELEDİYESİNE AİT ARAÇLAR', entry['name'])
        if not match or not entry['url'].endswith('.xlsx'):
            continue
        code = match[1]
        stream = io.BytesIO(download(entry['url'].replace('https://manisa.', 'https://www.manisa.'),
                                     'manisa-'+code+'.xlsx', 'www.manisa.bel.tr'))
        with zipfile.ZipFile(stream) as archive:
            if sum(f.file_size for f in archive.infolist()) > 10_000_000:
                raise ValueError('Oversize Manisa workbook')
        book = load_workbook(stream, read_only=True, data_only=True, keep_links=False)
        try:
            sheet = book.worksheets[0]
            if not (1 <= sheet.max_column <= 12 and 3 <= sheet.max_row <= 350):
                continue
            values = list(sheet.values)
            if 'TOPLU TAŞIMA OTOBÜSLERİ' not in str(values[1][0]):
                continue
            table = []
            for row in values[2:]:
                cells = [v.strftime('%H:%M') if isinstance(v,datetime.time) else
                         ' '.join(str(v).split()) if v is not None else '' for v in row]
                if not any(cells) or (cells[0].isdigit() and not any(cells[1:])):
                    continue
                if not any(cells[1:]):
                    table.append([dict(value=cells[0],col=len(cells),row=1)])
                else:
                    table.append([dict(value=v,col=1,row=1) for v in cells])
            if any(re.match(r'\d\d:\d\d',c['value']) for line in table for c in line):
                entry.update(id='belge-'+code,blocks=[dict(title='Belediyenin sefer tablosu',table=table,rows=[])])
        finally:
            book.close()


def sivas_lines(lines, get, clean, stops):
    lookup = {p['detail'].split()[-1]:p for p in stops}
    for line in lines:
        slug = urlsplit(line['url']).path.split('/')[-1]
        if not re.fullmatch(r'[a-z0-9-]+',slug):
            raise ValueError('Unexpected Sivas route')
        page = get(line['url'], 'sivas-'+slug)
        blocks = []
        for section in page.split('class="headerSaat">')[1:]:
            title = clean(section.split('</div>',1)[0])
            days = [clean(d) for d in re.findall(r'class="subheaderSaat">([^<]+)',section)]
            columns = section.split('class="kolon">')[1:]
            if len(days) != len(columns):
                raise ValueError('Unmatched day columns in '+slug)
            for day, column in zip(days,columns):
                rows = []
                for card in column.split('class="cardSaat"')[1:]:
                    text = clean(card.split('class="saat">',1)[-1].split('class="aciklama">',1)[0].rsplit('<div',1)[0])
                    note = clean(card.split('class="aciklama">',1)[-1].split('</div>',1)[0])
                    if re.match(r'^\d{1,2}:\d\d', text):
                        rows.append(text+(' · '+note if note else ''))
                if rows:
                    blocks.append(dict(title=title+' · '+day,rows=rows))
        routes = defaultdict(list)
        match = re.search(r'const duraklar\s*=\s*(\[.*?\]);',page,re.S)
        if match:
            for stop in json.loads(match[1]):
                ref = lookup.get((stop.get('linko') or '').split('/')[-1])
                if stop.get('durakLat') and stop.get('durakLng') and 35 < float(stop['durakLat']) < 43:
                    ref = point(stop['durakAd'],stop['durakLat'],stop['durakLng'])
                if ref:
                    routes[stop['hatAd']].append(ref)
        directions = [dict(label=name,points=points,path=[],week=[]) for name,points in routes.items()]
        if blocks or directions:
            line.update(id=slug, blocks=blocks, directions=directions)
    if sum(bool(line.get('blocks')) for line in lines)<15 or sum(bool(line.get('directions')) for line in lines)<15:
        raise ValueError('Incomplete Sivas schedules or stops')


def manulas(get, item):
    base = 'https://manulas.com.tr/'
    def data(slug):
        return json.loads(get(base+'api/public/'+slug,'manulas-'+slug))
    lines = [item(r['no']+' · '+r['name'],base+'hat/'+r['no'],id=r['no'])
             for r in data('routes') if re.fullmatch(r'[A-Za-z0-9-]+',r['no']) and
             not re.search(r'\btest\b',r['name'],re.I) and r['stopCount']]
    stops = [point(s['name'],s['lat'],s['lng'],'Durak '+s['id']) for s in data('stops')
             if 37 < s['lat'] < 40.5 and 26 < s['lng'] < 30]
    parking = [point(p['name'],p['latitude'],p['longitude'],p.get('address') or '')
               for p in data('parking-lots') if 37 < p['latitude'] < 40.5 and 26 < p['longitude'] < 30]
    return [('routes','MANULAŞ',lines,240),('stops','Duraklar',stops,2000),('parks','Otoparklar',parking,10)]
