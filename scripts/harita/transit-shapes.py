"""Rebuild independent 3D route previews from the Istanbul walk import's OSM PBF.
Usage: python scripts/harita/transit-shapes.py turkey.osm.pbf (osmium, shapely).
No journey searches, timetable information or provider geometry are inputs.
"""
import json
import math
import sys
from pathlib import Path

import osmium
from shapely.geometry import LineString, Point
from shapely.ops import substring

# Directional public_transport routes. Only the named stop-to-stop portions of
# the tracks are used. The Turyol relation uses ways between piers, no stop nodes.
routes = {
    7719075: ('metro', 'M1B'), 4289712: ('metro', 'M1B'),
    9987139: ('rail', 'B1'), 9468040: ('rail', 'B1'),
    19685236: ('bus', '98G'), 15540353: ('bus', '98G'),
    19813197: ('bus', '97G'), 13137374: ('bus', '97G'),
    19753979: ('bus', '78'), 12782159: ('bus', '78'),
    19685228: ('bus', '33'), 12597362: ('bus', '33'),
    16901696: ('bus', '16D'), 9173990: ('bus', '16D'),
    4473144: ('ferry', 'Turyol'),
}
source = sys.argv[1]


def objects(kind, ids):
    return osmium.FileProcessor(source, kind).with_filter(osmium.filter.IdFilter(ids))


members = {}
for rel in objects(osmium.osm.RELATION, routes.keys()):
    mode, code = routes[rel.id]
    if rel.tags.get('type') != 'route' or (mode != 'ferry' and rel.tags.get('ref') != code):
        raise ValueError(f'Unexpected route {rel.id}')
    members[rel.id] = [(m.type, m.ref, m.role) for m in rel.members]

way_ids = {i for ms in members.values() for typ, i, role in ms if typ == 'w' and not role}
node_ids = {i for ms in members.values() for typ, i, role in ms if typ == 'n'}
ways = {}
for way in objects(osmium.osm.WAY, way_ids):
    ways[way.id] = [n.ref for n in way.nodes]
    node_ids.update(ways[way.id])

# Use local metre scales for snapping and simplification.
coords, names = {}, {}
for node in objects(osmium.osm.NODE, node_ids):
    coords[node.id] = (node.location.lon * 84000, node.location.lat * 111000)
    names[node.id] = node.tags.get('name', '')


def shape(ref, mode, code):
    parts = [ways[i] for typ, i, role in members[ref] if typ == 'w' and not role]
    path = parts[0][:]
    if path[0] in (parts[1][0], parts[1][-1]):
        path.reverse()
    for part in parts[1:]:
        if path[-1] == part[-1]:
            part = part[::-1]
        if path[-1] != part[0]:
            raise ValueError(f'Disconnected shape {ref}')
        path.extend(part[1:])
    line = LineString([coords[n] for n in path])
    # The return relation for 33 lists its ways in the outbound order.
    if ref == 12597362 and path[0] != path[-1] and coords[path[0]][0] < coords[path[-1]][0]:
        line = LineString(list(line.coords)[::-1])
    positions = []
    if mode == 'ferry':
        if len(parts) != 2 or math.dist(coords[path[0]], (29.02389*84000, 40.99381*111000)) > 100:
            raise ValueError('Check pier order')
        positions = [(0, 'Kadıköy'), (line.project(Point(coords[parts[0][-1]])), 'Karaköy'),
                     (line.length, 'Eminönü')]
    else:
        for typ, i, role in members[ref]:
            if typ != 'n' or not role.startswith('platform' if mode == 'bus' else 'stop'):
                continue
            point = Point(coords[i])
            if line.distance(point) > 90 or not names[i]:
                raise ValueError(f'Check stop {i} on {ref}')
            positions.append((line.project(point), names[i]))
        # İETT /api/iett/durak-detay?hatKodu=98G, D stop 20 (111423),
        # missing from this direction's OSM platforms on 2027-01-02.
        if ref == 19685236 and not any(name == 'Esenler' for _, name in positions):
            stop = Point(28.87948 * 84000, 41.043831 * 111000)
            if line.distance(stop) > 30:
                raise ValueError('Recheck 98G stop 111423')
            positions.append((line.project(stop), 'Esenler'))
    positions.sort()
    if len(positions) < 2:
        raise ValueError(f'No stops for {ref}')
    # Preserve all platform anchors while simplifying the intervening track.
    points, stops = [], []
    previous = positions[0][0]
    for offset, name in positions:
        if offset > previous:
            part = substring(line, previous, offset).simplify(4)
            points.extend(list(part.coords)[1:])
        elif not points:
            points.append(line.interpolate(offset).coords[0])
        stops.append([name, len(points) - 1])
        previous = offset
    return dict(relation=ref, mode=mode, code=code, stops=stops,
                path=[[round(y/111000, 6), round(x/84000, 6)] for x, y in points])


result = {'source': '© OpenStreetMap contributors, ODbL https://www.openstreetmap.org/copyright · İETT',
          'routes': [shape(ref, *route) for ref, route in routes.items()]}
target = Path(__file__).resolve().parents[2] / 'src/data/transit/city-shapes.json'
target.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
