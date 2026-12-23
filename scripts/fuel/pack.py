"""Run bounds.py then pack.py in a scratch directory, passing the target data folder.
Source: github.com/topografya/veri, Türkiye districts, © OpenStreetMap contributors, ODbL 1.0.
"""
import gzip, pathlib, sys, json
dest = pathlib.Path(sys.argv[1])
dest.mkdir(exist_ok=True, parents=True)
index = []
def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
with (dest/'districts.bin').open('wb') as output:
    for code in range(1,82):
        topo = json.loads(pathlib.Path(f'bounds/{code:02}.topo.json').read_bytes())
        sx,sy = topo['transform']['scale']
        tx,ty = topo['transform']['translate']
        paths = []
        for arc in topo['arcs']:
            x = y = 0
            path = []
            for dx,dy in arc:
                x += dx
                y += dy
                path.append([round(tx+x*sx,6), round(ty+y*sy,6)])
            paths.append(path)
        def ring(ids):
            return [point for i in ids for point in (paths[i] if i>=0 else paths[~i][::-1])[:-1]]
        for geo in topo['objects']['ilce']['geometries']:
            p = geo['properties']
            for polygon in ([geo['arcs']] if geo['type']=='Polygon' else geo['arcs']):
                rings = [ring(ids) for ids in polygon]
                xx,yy = zip(*rings[0])
                blob = gzip.compress(compact(rings),mtime=0)
                index.append([min(xx),min(yy),max(xx),max(yy),p['il_adi'],p['ilce_adi'],output.tell(),len(blob)])
                output.write(blob)
assert len(set(item[4] for item in index)) == 81
(dest/'index.json').write_bytes(compact(index))
print(len(index),'polygons')
