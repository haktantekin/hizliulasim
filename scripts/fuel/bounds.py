"""Download Turkish district boundaries from topografya/veri (© OpenStreetMap contributors, ODbL)."""
import concurrent.futures, pathlib, subprocess, json

def fetch(code):
    path = pathlib.Path(f'bounds/{code:02}.topo.json')
    path.parent.mkdir(exist_ok=True)
    if not path.exists():
        subprocess.run(['curl','-fsSL','--retry','2','--max-time','40','https://raw.githubusercontent.com/topografya/veri/yayin/sinirlar/ilce/'+path.name,'-o',str(path)],check=True)
    assert json.loads(path.read_bytes())['objects']['ilce']['geometries']
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    list(pool.map(fetch,range(1,82)))
