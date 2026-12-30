import { Matrix4, type BufferGeometry, Vector3 } from 'three';
import { MercatorCoordinate, type CustomLayerInterface } from 'maplibre-gl';
import { districtPainter } from './district-painter';
import { buildVillage, buildGrove } from './buildings';
import { treeLimit } from './tree-grid';
import { landmarks } from './landmarks';

type Grove = { center: [number, number]; points: number[][] };

export function districtLayer(compact = false, clip = false, grove?: Grove) {
  const projection = new Matrix4();
  let points: BufferGeometry | undefined;
  const model = new Matrix4();
  function position(center: Grove['center']) {
    const origin = MercatorCoordinate.fromLngLat(center);
    const unit = origin.meterInMercatorCoordinateUnits();
    model.makeTranslation(origin.x, origin.y, 0).scale(new Vector3(unit, unit, unit));
  }
  position(grove?.center ?? [29.03024, 41.049361]);
  const lastStill = new Matrix4();
  let current = false;
  let renderer: ReturnType<typeof districtPainter>;
  let village: ReturnType<typeof buildVillage> | ReturnType<typeof buildGrove>;
  let activeMap: Parameters<NonNullable<CustomLayerInterface['onAdd']>>[0];
  const layer: CustomLayerInterface = {
    id: grove ? 'district-grove' : 'ortakoy-3d',
    type: 'custom',
    renderingMode: '3d',
    onAdd(map, gl) {
      activeMap = map;
      renderer = districtPainter(gl as WebGL2RenderingContext);
      if (grove) {
        village = buildGrove(treeLimit(compact));
        village.refill(grove.points);
      } else {
        village = buildVillage(compact, clip);
        points = landmarks();
      }
    },
    render(gl, input) {
      if (activeMap.getPitch() < 4 || (clip && activeMap.getZoom() < 14)) return;
      projection.fromArray(input.defaultProjectionData.mainMatrix).multiply(model);
      // MapLibre renders the final still frame on moveend, including cancelled gestures.
      const inMotion = activeMap.isMoving();
      const width = gl.drawingBufferWidth / activeMap.getPixelRatio();
      // An uncropped instanced draw of a whole district is expensive on phones.
      // Reuse the visible high-detail batch as more building tiles finish drawing.
      if (!grove) village.updateTrees(inMotion ? projection : null, width);
      else if (inMotion || !current || !lastStill.equals(projection)) {
        village.updateTrees(projection, width, !inMotion);
        current = !inMotion;
        if (current) lastStill.copy(projection);
      }
      renderer.render(projection, village, points);
    },
    onRemove() {
      renderer?.dispose();
    },
  };
  function relocate(next: Grove) {
    if (!('refill' in village)) return;
    position(next.center);
    village.refill(next.points);
    grove = next;
    current = false;
    activeMap.triggerRepaint();
  }
  return Object.assign(layer, { relocate });
}
