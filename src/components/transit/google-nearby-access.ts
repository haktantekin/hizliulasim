import { nearbyAccessPoints, type Neighborhood } from '@/lib/transit/nearby-access';
import { warningPin } from './walk-warning-pin';

export function plotGoogleAccess(map: google.maps.Map, layer: Neighborhood) {
  const overlay = new google.maps.OverlayView();
  const popup = new google.maps.InfoWindow({ disableAutoPan: true, maxWidth: 242 });
  const pane = document.createElement('div');
  const nodes = new Map<string, { node: HTMLElement; pos: google.maps.LatLng }>();
  let mounted = false;
  function position() {
    if (!mounted) return;
    const projection = overlay.getProjection();
    for (const { pos, node } of nodes.values()) {
      const pixel = projection.fromLatLngToDivPixel(pos);
      node.hidden = !pixel;
      if (pixel) node.style.transform = 'translate(' + pixel.x + 'px,' + pixel.y + 'px) translate(-50%,-100%)';
    }
  }
  function update() {
    const bounds = map.getBounds();
    if (!mounted || !bounds) return;
    const sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
    const { clientWidth, clientHeight } = map.getDiv();
    const projection = overlay.getProjection();
    const points = nearbyAccessPoints(layer, [sw.lat(), sw.lng(), ne.lat(), ne.lng()], (map.getZoom() ?? 0) - 1,
      clientWidth, clientHeight, coord => projection.fromLatLngToContainerPixel(new google.maps.LatLng(...coord)));
    const stale = new Set(nodes.keys());
    for (const point of points) {
      const key = point.kind + point.coordinate.join(',');
      stale.delete(key);
      if (nodes.has(key)) continue;
      const pos = new google.maps.LatLng(...point.coordinate);
      const node = warningPin(point, null, content => {
        popup.setContent(content);
        popup.setPosition(pos);
        popup.open({map, shouldFocus: false});
      });
      Object.assign(node.style, {position:'absolute', left:'0', top:'0'});
      google.maps.OverlayView.preventMapHitsAndGesturesFrom(node);
      pane.append(node);
      nodes.set(key, {node, pos});
    }
    for (const key of stale) {
      nodes.get(key)?.node.remove();
      nodes.delete(key);
    }
    position();
  }
  overlay.onAdd = () => {
    overlay.getPanes()?.overlayMouseTarget.append(pane);
  };
  overlay.draw = () => {
    if (mounted) position();
    else { mounted = true; update(); }
  };
  overlay.onRemove = () => { mounted = false; pane.remove(); };
  const idle = map.addListener('idle', update);
  const click = map.addListener('click', () => popup.close());
  overlay.setMap(map);
  return () => {
    idle.remove();
    click.remove();
    popup.close();
    overlay.setMap(null);
    nodes.clear();
  };
}
