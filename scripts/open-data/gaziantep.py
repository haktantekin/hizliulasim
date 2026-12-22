"""Build Gaziantep weekly timetables from the municipality's GTFS, from the project root."""
import collections
import csv
import io
import json
import pathlib
import re
import subprocess
import sys
import zipfile

def download(url):
    return subprocess.check_output(['curl','-fsSL','--max-time','75',url])

def text(value):
    return ' '.join(value.replace('i\u0307','i').strip().split())

def dump(name, data):
    path=pathlib.Path('src/data/gaziantep-'+name+'.json')
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')

def build(z,date):
    def rows(name):
        return csv.DictReader(io.TextIOWrapper(z.open(name+'.txt'),encoding='utf-8-sig',newline=''))
    days = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday']
    calendar = {r['service_id']: ''.join(r[d] for d in days) for r in rows('calendar')}
    if 'calendar_dates.txt' in z.namelist() or set(calendar.values()) != {'1111100','0000010','0000001'}:
        raise ValueError('Check new service calendar')
    slots = ['1111100','0000010','0000001']
    routes={r['route_id']:r for r in rows('routes')}
    stops={r['stop_id']:[text(r['stop_name']),float(r['stop_lat']),float(r['stop_lon'])] for r in rows('stops')}
    trips={r['trip_id']:r for r in rows('trips')}
    shapes=collections.defaultdict(list)
    for r in rows('shapes'):
        shapes[r['shape_id']].append((int(r['shape_pt_sequence']),float(r['shape_pt_lon']),float(r['shape_pt_lat'])))
    paths={k:[[lon,lat] for _,lon,lat in sorted(points)] for k,points in shapes.items()}
    patterns=collections.defaultdict(dict)
    calls=collections.defaultdict(list)
    for r in rows('stop_times'):
        calls[r['trip_id']].append((int(r['stop_sequence']),r['stop_id'],r['departure_time']))
    for trip, row in trips.items():
        seq=sorted(calls[trip])
        first=seq[0][2]
        if not re.fullmatch(r'[0-4]\d:[0-5]\d:[0-5]\d', first): raise ValueError(first)
        order=tuple(p[1] for p in seq)
        if not all(p in stops for p in order): raise ValueError('Unknown stop')
        key=(row['direction_id'],row['shape_id'],order)
        group=patterns[row['route_id']].setdefault(key,[[],[],[]])
        group[slots.index(calendar[row['service_id']])].append(first[:5])
    lines=[]
    details={}
    for route, row in routes.items():
        code=row['route_short_name']
        if code.lower() in details or not re.fullmatch('[a-zA-Z0-9-]+',code): raise ValueError(code)
        variants=[]
        for (direction,shape,order),times in sorted(patterns[route].items()):
            if not paths.get(shape) or not order: raise ValueError(code)
            variants.append(dict(direction=direction,shape=shape,stops=order,week=[sorted(t) for t in times]))
        if not variants: raise ValueError(code)
        seq=variants[0]['stops']
        lines.append(dict(code=code,name=text(row['route_long_name']),mode={'3':'Otobüs','0':'Tramvay','2':'Gaziray'}[row['route_type']],
                          origin=stops[seq[0]][0],destination=stops[seq[-1]][0]))
        details[code.lower()]=variants
    print(len(lines),'lines',len(trips),'trips',sum(len(x) for x in details.values()),'patterns')
    if len(lines)<150 or len(stops)<3000: raise ValueError('Incomplete feed')
    dump('index',dict(date=date,lines=sorted(lines,key=lambda r:r['code'])))
    dump('routes',dict(details=details,stops=stops,paths=paths))

if __name__=='__main__':
    if len(sys.argv)==3:
        feed,source_date=sys.argv[1:]
    else:
        meta=json.loads(download('https://acikveri.gaziantep.bel.tr/api/3/action/package_show?id=toplu-ulasim-gtfs-verileri'))
        resource=next(r for r in meta['result']['resources'] if r['format'].lower()=='zip')
        if not resource['url'].startswith('https://acikveri.gaziantep.bel.tr/'): raise ValueError('Unexpected origin')
        feed=io.BytesIO(download(resource['url']))
        source_date=resource['last_modified'][:10]
    with zipfile.ZipFile(feed) as archive:
        build(archive,source_date)
