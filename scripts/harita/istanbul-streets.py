"""Build city-clipped inputs for both Istanbul walking layers, offline.

python -m pip install osmium shapely numpy
python scripts/harita/istanbul-streets.py turkey-latest.osm.pbf .tmp/streets
node --experimental-strip-types scripts/harita/istanbul-terrain.mjs .tmp/terrain12
node --experimental-strip-types scripts/harita/istanbul-walk-access.mjs .tmp/streets/access-osm.json .tmp/streets/crossings.json
node --experimental-strip-types scripts/harita/istanbul-pedestrian.mjs .tmp/streets/pedestrian-net.json
node --experimental-strip-types --test src/lib/transit/mobility-network.test.ts src/lib/transit/walk-*.test.ts

Source: https://download.geofabrik.de/europe/turkey.html (OpenStreetMap, ODbL).
No account data, user routes or live Overpass requests.
"""
import json
from pathlib import Path
import sys

import osmium as osm
import shapely

pbf, out = sys.argv[1], Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
with osm.io.Reader(pbf, osm.osm.NOTHING) as reader:
    date = reader.header().get("osmosis_replication_timestamp")
if not date:
    raise RuntimeError("Missing snapshot date")

nodes, ways, tags = {}, [], {}
boundary = None
factory = osm.geom.GeoJSONFactory()
source = (osm.FileProcessor(pbf).with_locations("sparse_mem_array")
          .with_areas(osm.filter.TagFilter(("ISO3166-2", "TR-34")))
          .with_filter(osm.filter.KeyFilter(
              "ISO3166-2", "highway", "kerb", "kerb:height", "barrier", "foot", "stroller",
              "wheelchair", "access", "locked", "indoor", "smoothness", "conveying",
              "surface", "crossing", "railway", "foot:conditional", "access:conditional")))
# The broad window only limits temporary storage. The actual clip uses the
# provincial multipolygon, including the islands and both sides of the strait.
def near(p):
    return p.location.valid() and 40.69 < p.lat < 41.7 and 27.8 < p.lon < 30.1

def obstacle(t):
    return t.get('highway') == 'steps' or 'kerb' in t or 'kerb:height' in t or t.get('barrier') == 'kerb'

for obj in source:
    if obj.is_area():
        if not obj.from_way() and obj.tags.get('ISO3166-2') == 'TR-34':
            boundary = shapely.from_geojson(factory.create_multipolygon(obj))
    elif obj.is_node() and near(obj):
        tags[obj.id] = dict(obj.tags)
        if obstacle(tags[obj.id]):
            nodes[obj.id] = (obj.lon, obj.lat)
    elif obj.is_way() and len(obj.nodes) >= 2 and near(obj.nodes[0]):
        t = dict(obj.tags)
        if 'highway' not in t and not obstacle(t):
            continue
        for n in obj.nodes:
            if near(n):
                nodes[n.ref] = (n.lon, n.lat)
        ways.append({"type": "way", "id": obj.id, "nodes": [n.ref for n in obj.nodes], "tags": t})

if boundary is None or not boundary.is_valid:
    raise RuntimeError("Missing or invalid TR-34 polygon")
shapely.prepare(boundary)
inside = shapely.intersects_xy(boundary, *zip(*nodes.values()))
nodes = {key: {"lat": lat, "lon": lon} for (key, (lon, lat)), keep in zip(nodes.items(), inside) if keep}
print("TR-34", date, boundary.bounds, len(nodes), "nodes", flush=True)
features, crossings = [], []
kerbs = {key for key in nodes if obstacle(tags.get(key, {}))}
meta = {"osm3s": {"timestamp_osm_base": date}}
with (out / "pedestrian-net.json").open("w", encoding="utf8") as stream:
    stream.write(json.dumps(meta)[:-1] + ',"elements":[')
    for key, pos in nodes.items():
        node = {"type": "node", "id": key, **pos}
        if key in tags:
            node["tags"] = tags[key]
        if key in kerbs:
            features.append(node)
        stream.write(json.dumps(node, ensure_ascii=False) + ',\n')
    written = 0
    for way in ways:
        ids = way["nodes"]
        if not any(key in nodes for key in ids):
            continue
        # Keep original references. Missing nodes must break the way at the
        # boundary, never turn into an artificial edge across an excluded area.
        if "highway" in way["tags"]:
            # An explicit break distinguishes the province boundary from
            # an incomplete or corrupted extract during a local refresh.
            clipped = {**way, "nodes": [key if key in nodes else None for key in ids]}
            stream.write((',' if written else '') + json.dumps(clipped, ensure_ascii=False) + '\n')
            written += 1
        if obstacle(way["tags"]) or not kerbs.isdisjoint(ids):
            if not all(key in nodes for key in ids):
                continue
            way["geometry"] = [nodes[key] for key in ids]
            if obstacle(way["tags"]):
                features.append(way)
            if 'highway' in way["tags"] and not kerbs.isdisjoint(ids):
                crossings.append(way)
    stream.write("]}")
for filename, data in [('access-osm.json', features), ('crossings.json', crossings)]:
    (out / filename).write_text(json.dumps({**meta, "elements": data}, ensure_ascii=False), encoding="utf8")
print(written, "streets,", len(features), "potential obstacles,", len(crossings), "crossing ways")
