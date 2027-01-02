// These links describe a gap in sidewalk data, never an accessible sidewalk.
// Only traverse existing OSM edges. A signal, proximity or geometric
// intersection does not establish pedestrian access or a crossing.
export function pedestrianAnchor(t = {}) {
  if (t.crossing === 'no' || t.crossing === 'unmarked' || t['crossing:markings'] === 'no') return false;
  return t.highway === 'crossing' && ['marked', 'traffic_signals', 'zebra', 'uncontrolled'].includes(t.crossing);
}

export function candidateStreet(t) {
  if (!['primary', 'secondary'].includes(t.highway) || !(t.name || t['name:tr'])) return false;
  if (t.ref || t.int_ref || /\b(?:[DOE][ -]?\d{1,3}\b|yan\s*yol|otoyol|bağlantı yolu)/iu.test(t.name || t['name:tr']))
    return false;
  if (t.junction || t.bridge || t.tunnel || t.ford || t.construction || t.motorroad === 'yes' ||
      t.expressway === 'yes' || t.access || t.foot || t['access:conditional'] || t['foot:conditional'] ||
      t['oneway:foot'] || t.crossing === 'no' || t.barrier || t.area === 'yes') return false;
  if (Object.keys(t).some(key => key === 'sidewalk' || key.startsWith('sidewalk:'))) return false;
  return !t.maxspeed || (/^\d+$/.test(t.maxspeed) && Number(t.maxspeed) <= 50);
}

// At least one end must be a mapped pedestrian anchor. A short two-way
// side street posted at <=30 km/h can also meet an adjacent junction, but
// only within 20 m of that junction. No joining roads by distance.
export function* pedestrianLinks(adjacency) {
  const local = (edge) => edge.slow && !edge.divided;
  const terminal = (n) => n.anchor || n.connected || adjacency.get(n)?.some(local);
  const emitted = new Set();
  for (const [start, options] of adjacency) {
    if (!terminal(start)) continue;
    for (const first of options) {
      const chain = [];
      let edge = first, distance = 0;
      while (edge && (distance += edge.length) <= 200 && edge.to !== start) {
        chain.push(edge);
        const end = edge.to;
        if (terminal(end)) {
          const slow = adjacency.get(start)?.some(local) || adjacency.get(end)?.some(local);
          const approach = slow && distance <= 20 && chain.every(x => !x.divided && x.secondary);
          if (start.anchor || end.anchor || approach || (distance <= 80 && chain.every(local))) {
            const key = chain[0].id + ':' + edge.id;
            if (!emitted.has(key)) {
              emitted.add(edge.id + ':' + chain[0].id);
              yield chain.slice();
            }
          }
        }
        if (end.anchor) break;
        const next = adjacency.get(end).filter(x => x.name === first.name && x.id !== edge.id);
        edge = next.length === 1 ? next[0] : null;
      }
    }
  }
}
