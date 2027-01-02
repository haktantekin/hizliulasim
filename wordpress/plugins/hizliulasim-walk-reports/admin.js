(() => {
  const el = document.getElementById('hu-wr-map');
  if (!el) return;
  const rows = [...document.querySelectorAll('.hu-wr .wr-list a[data-point]')];
  const current = rows.find(row => row.hasAttribute('aria-current'));
  if (!current || !window.L) {
    el.textContent = 'Harita yüklenemedi. Koordinatlar aşağıda.';
    return;
  }
  const point = row => row.dataset.point.split(',').map(Number);
  const map = L.map(el, {scrollWheelZoom: false, attributionControl: false}).setView(point(current), 18);
  L.control.attribution({prefix: false}).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>',
  }).addTo(map);
  for (const row of rows) {
    const active = row === current;
    const icon = L.divIcon({className: 'wr-pin' + (active ? ' wr-active' : ''), iconSize: [24, 24]});
    const marker = L.marker(point(row), {
      icon, title: row.querySelector('strong').textContent, zIndexOffset: active ? 1000 : 0,
    }).addTo(map);
    marker.on('click', () => { if (!active) row.click(); });
  }
  current.parentNode.scrollTop = current.offsetTop;
  new ResizeObserver(() => map.invalidateSize()).observe(el);
})();
