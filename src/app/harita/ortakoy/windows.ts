// Repeat a single window bay on each wall. Roof vertices sample the white corner.
export function windowBay() {
  const pixels = new Uint8Array(32 * 32 * 4).fill(255);
  for (let y = 7; y <= 24; y++) {
    for (let x = 9; x <= 22; x++) {
      const rgb = y < 9 ? [212, 204, 191] : y > 21 ? [87, 103, 132] : [119, 148, 178];
      pixels.set(rgb, (y * 32 + x) * 4);
    }
  }
  return { data: pixels, width: 32, height: 32 };
}

// At Istanbul's latitude the wall pattern is about four metres wide at z16.
// Change the pixel ratio at integer zooms so floors keep their physical size.
export function facadePattern(map: import('maplibre-gl').Map) {
  for (let z = 15; z <= 19; z++) {
    const name = 'hu-window-' + z;
    if (map.hasImage(name)) continue;
    const image = windowBay();
    for (let i = 0; i < image.data.length; i += 4) {
      if (image.data[i] === 255) image.data.set([255, 239, 215], i);
    }
    map.addImage(name, image, { pixelRatio: 2 ** (19 - z) });
  }
  return [
    'step',
    ['zoom'],
    'hu-window-15',
    16,
    'hu-window-16',
    17,
    'hu-window-17',
    18,
    'hu-window-18',
    19,
    'hu-window-19',
  ];
}
