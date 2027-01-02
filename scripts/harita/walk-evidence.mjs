// Evidence for automatic promotion only. Never add edges to the OSM network.
import { slopeBands } from '../../src/lib/transit/walk-elevation.ts';

export function bounds([, a, b]) {
  return [Math.min(a[0], b[0]) - .012, Math.min(a[1], b[1]) - .016,
    Math.max(a[0], b[0]) + .012, Math.max(a[1], b[1]) + .016];
}
export function inside([s, w, n, e], lat, lon) {
  return lat >= s && lat <= n && lon >= w && lon <= e;
}

function distance([lat, lon], [x, y], [u, v] = [x, y]) {
  const dx = (u - x) * 83920, dy = (v - y) * 111195;
  const a = (lon - x) * 83920, b = (lat - y) * 111195;
  const t = Math.max(0, Math.min(1, (a * dx + b * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a - t * dx, b - t * dy);
}

export function municipalEvidence(zones, gates, streets) {
  const near = ([x, y]) => zones.some(zone => inside(zone, y, x));
  const vehicles = gates.features.filter(f => near(f.geometry.coordinates) &&
    /ARAÇ|TAŞIT/u.test(f.properties.GATE_NAME.toLocaleUpperCase('tr')));
  const lines = streets.features.flatMap(({ geometry: g }) =>
    g.type === 'LineString' ? [g.coordinates] : g.coordinates).filter(line => line.some(near));
  return {
    vehicles: vehicles.map(f => f.properties.GATE_NAME),
    streets: lines.length,
    vehicleGate(a, b) {
      return vehicles.some(f => distance(f.geometry.coordinates.slice().reverse(), a.slice().reverse(), b.slice().reverse()) < 40);
    },
    // Both ends and the interior must follow the SAME municipal polyline.
    pedestrianised(a, b) {
      const count = Math.ceil(Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 83920) / 4);
      return lines.some(line => {
        for (let i = 0; i <= count; i++) {
          const p = a.map((value, j) => value + (b[j] - value) * i / count);
          if (!line.some((q, j) => j && distance(p, line[j - 1], q) <= 3)) return false;
        }
        return true;
      });
    },
  };
}

function kerbClear(t = {}) {
  const height = t['kerb:height'] ?? (t.barrier === 'kerb' ? t.height : undefined);
  if (height !== undefined) {
    const match = height.trim().replace(',', '.').match(/^(\d*\.?\d+)\s*(cm|m|mm)?$/);
    if (!match || +match[1] * ({ cm: 1, mm: .1 }[match[2]] ?? 100) > 3) return false;
  }
  return ['lowered', 'flush', 'no'].includes(t.kerb) || (!t.kerb && height !== undefined);
}

// A traffic light alone may be for vehicles. A signal shared with an
// explicitly marked pedestrian crossing still needs kerb evidence.
function crossingNode(t) {
  return t?.highway === 'crossing' ||
    (t?.highway === 'traffic_signals' && t.crossing === 'traffic_signals');
}

export function evidenceFilter(ibb, osm) {
  // A footpath sharing a node with an arterial is not proof of a usable
  // crossing. Separate bridges with no shared node remain independent.
  const arterial = new Map();
  for (const w of osm.elements) {
    if (w.type !== 'way' || !(w.tags.highway === 'busway' ||
        /^(primary|secondary|trunk|motorway)/.test(w.tags.highway) || Number(w.tags.maxspeed) > 50)) continue;
    const name = w.tags['name:tr'] || w.tags.name || '';
    for (const id of w.nodes) {
      // At an ambiguous junction retain the restriction but never guess a name.
      arterial.set(id, arterial.has(id) && arterial.get(id) !== name ? '' : name);
    }
  }
  const restrict = ({ tags: road }, a, b, grade) => {
    if (grade >= slopeBands[3].min * 10 || road.construction || road.motorroad === 'yes' ||
        road.ford || road.junction || road.highway.endsWith('_link')) return 3;
    const structure = (road.bridge && road.bridge !== 'no') || (road.tunnel && road.tunnel !== 'no');
    if (structure && ibb.vehicleGate(a.point, b.point)) return 3;
    const alongArterial = /^(primary|secondary)/.test(road.highway);
    if (Number(road.maxspeed) > 50 ||
        (!alongArterial && [a, b].some(p => arterial.has(p.osm) &&
          (!crossingNode(p.tags) || !kerbClear(p.tags)))))
      return 3;
    const crossing = road.footway === 'crossing' || road.path === 'crossing';
    if (crossing && !kerbClear(road) && !(kerbClear(a.tags) && kerbClear(b.tags))) return 3;
    let mask = 0;
    let gate = 0;
    for (const t of [road, a.tags ?? {}, b.tags ?? {}]) {
      // Keep both low bits blocked on a lift gate. The upper bit records
      // which end can be approached, never crossed, on a dedicated path.
      if (t !== road && t.barrier === 'lift_gate' && Object.keys(t).length === 1 &&
          !crossing && !structure && !gate && !road.barrier &&
          ['footway', 'pedestrian'].includes(road.highway)) {
        gate = t === a.tags ? 4 : 8;
        continue;
      }
      if (t['access:conditional'] || t['foot:conditional'] || t.crossing === 'no' ||
          (t.barrier && t.barrier !== 'kerb') ||
          ((crossingNode(t) || t.railway === 'tram_crossing' || t.kerb || t['kerb:height'] || t.barrier === 'kerb') && !kerbClear(t)) ||
          ['bad', 'very_bad', 'horrible', 'very_horrible', 'impassable'].includes(t.smoothness) ||
          ['gravel', 'sand', 'mud', 'dirt', 'cobblestone', 'unpaved', 'ground', 'grass'].includes(t.surface)) return 3;
      for (const prefix of ['', 'sidewalk:left:', 'sidewalk:right:', 'sidewalk:both:']) {
        if (t[prefix + 'wheelchair'] && t[prefix + 'wheelchair'] !== 'yes') mask |= 1;
        if (t[prefix + 'stroller'] && t[prefix + 'stroller'] !== 'yes') mask |= 2;
        if (prefix && t[prefix + 'kerb'] === 'raised') return 3;
      }
    }
    if (gate) return mask ? 3 : gate | 3;
    if (['footway', 'pedestrian'].includes(road.highway) ||
        (road.highway === 'path' && road.foot === 'designated')) return mask;
    // A road name, foot=yes or a single lowered kerb never establishes a sidewalk.
    if (structure || road.sidewalk === 'separate' || road.sidewalk === 'no' ||
        ['no', 'separate'].includes(road['sidewalk:left']) || ['no', 'separate'].includes(road['sidewalk:right']) ||
        (alongArterial && !(Number(road.maxspeed) <= 50))) return 3;
    if (road.sidewalk === 'both' || road['sidewalk:both'] === 'yes' ||
        (road['sidewalk:left'] === 'yes' && road['sidewalk:right'] === 'yes')) return mask;
    // İBB pedestrianisation is corroboration only. Require explicit profile access as well.
    if (road.foot !== 'designated' || !['living_street', 'residential', 'service'].includes(road.highway) ||
        !ibb.pedestrianised(a.point, b.point)) return 3;
    return mask | (road.wheelchair === 'yes' ? 0 : 1) | (road.stroller === 'yes' ? 0 : 2);
  };
  // Use the actual shared road nodes for an unnamed crossing in a preview.
  // This label never supplies access evidence or changes turn instructions.
  restrict.crossingName = (road, a, b) => {
    if (road.highway !== 'footway' || (road.footway && road.footway !== 'crossing')) return;
    const names = [a, b].filter(p => crossingNode(p.tags)).map(p => arterial.get(p.osm));
    if (names[0] && names.every(name => name === names[0])) return names[0];
  };
  return restrict;
}
