"""Refresh Izmir rail stops and published fallback schedules. Run from repository root."""
import datetime as dt
import json
import pathlib
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

target = pathlib.Path('src/data')
base = 'https://openapi.izmir.bel.tr/api/'

def fetch(path):
    time.sleep(.5)
    data = subprocess.check_output(['curl', '-fsS', '--max-time', '12', '--retry', '1', base+path])
    return json.loads(data)

def write(name, payload):
    dest = target / ('izmir-'+name+'.json')
    temp = dest.with_suffix('.tmp')
    temp.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':'))+'\n', encoding='utf-8')
    temp.replace(dest)

def rail_line(line):
    number = str(line['HatId'])
    stops = fetch('tramvay/istasyonlar/'+number)
    if not stops:
        raise ValueError(number)
    return dict(label=line['Adi'].strip()+' · '+line['Aciklama'], stops=stops,
                service=fetch('tramvay/seferler/'+number) or [])

def schedule(key):
    kind, a, b = key.split('/')
    path = ('izban/sefersaatleri/' if kind == 'izban' else 'izdeniz/iskelesefersaatleri/')+a+'/'+b
    try:
        raw = fetch(path)
        if kind == 'izban':
            if not raw or any(x['HareketIstasyonId'] != int(a) or x['VarisIstasyonId'] != int(b) for x in raw):
                raise ValueError(key)
            return key, [[x['HareketSaati'],x['VarisSaati']] for x in raw]
        if raw['iskeleId'] != int(a) or raw['gunId'] != int(b):
            raise ValueError(key)
        return key, [[x['KalkisSaati'], [v['iskeleAdi'] for v in x['VarisYerleri']],x['arabaliVapurSeferi'],x['Aciklama'] or ''] for x in raw['seferler']]
    except (TypeError, subprocess.CalledProcessError, ValueError, KeyError):
        print('Unavailable:',key,flush=True)
        return key, None

def main():
    today = dt.date.today().isoformat()
    with ThreadPoolExecutor(2) as pool:
        izban = sorted(fetch('izban/istasyonlar'),key=lambda s:-s['IstasyonSirasi'])
        metro = [x for x in fetch('metro/istasyonlar') if x['AktifMi']]
        piers = [x for x in fetch('izdeniz/iskeleler') if x['AktifMi']]
        trams = list(pool.map(rail_line,fetch('tramvay/hatlar')))
        if len(izban)<41 or len(metro)<24 or len(trams)<8 or not piers:
            raise ValueError('Incomplete directory')
        write('rail',dict(date=today,izban=izban,metro=metro,service=fetch('metro/sefersaatleri'),trams=trams,piers=piers))
        print('Rail directory ready', flush=True)
        queries = [f'izban/{a}/{b}' for n in (34,15,21,1,10) for a,b in [(n,31),(31,n)]]
        queries += [f"vapur/{p['IskeleId']}/{day}" for p in piers for day in range(1,8)]
        result = dict(pool.map(schedule, queries))
        data = {k:v for k,v in result.items() if v}
        print('Nonempty schedules',len(data))
        if len(data)<45:
            raise ValueError('Incomplete timetable')
        write('service',dict(date=today, journeys=data))

if __name__ == '__main__':
    main()
