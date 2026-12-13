(() => {
  'use strict';
  const root = document.getElementById('hu-motion');
  if (!root) return;
  const rows = root.querySelector('#hm-sessions');
  const status = root.querySelector('[data-status]');
  const filter = root.querySelector('#hm-filter');
  const pause = root.querySelector('#hm-pause');
  const labels = {
    view: 'Sayfa açıldı', link: 'Bağlantıya tıkladı', external: 'Dış bağlantıya tıkladı',
    scroll: 'Sayfayı kaydırdı', idle: 'Beklemeye geçti', resume: 'Yeniden etkin',
    route_search: 'Rota aradı', route_result: 'Rota sonucu geldi', map_open: 'Harita açıldı',
    stop: 'Durağa tıkladı', line: 'Hatta tıkladı', schedule: 'Sefer saatleri',
    favorite: 'Favorilere ekledi', guide_read: 'Okuma eşiğine ulaştı', hidden: 'Sayfa görünmüyor',
  };
  const sources = { google: 'Google', openai: 'ChatGPT', bing: 'Bing', other: 'Diğer siteler', unattributed: 'Doğrudan / belirsiz' };
  const clock = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', timeStyle: 'medium' });
  const when = stamp => clock.format(new Date(stamp * 1000));
  const duration = s => s >= 60 ? Math.floor(s / 60) + ' dk ' + s % 60 + ' sn' : s + ' sn';
  const element = (tag, title, className) => {
    const node = document.createElement(tag);
    if (title !== undefined) node.textContent = title;
    if (className) node.className = className;
    return node;
  };
  let data;
  let opened = '';
  let pending = false;
  let paused = false;

  function describe(item, now) {
    const last = item.events.at(-1);
    const away = now - item.seen > 90 || last?.kind === 'hidden';
    const quiet = item.scroll === 0 && item.active + item.idle >= 30 &&
      item.idleFor >= item.active + item.idle && item.events.every(e => ['view', 'idle', 'hidden', 'map_open', 'route_result'].includes(e.kind));
    const state = away ? 'away' : item.idleFor >= 30 ? 'idle' : 'active';
    const label = now - item.seen > 90 ? 'Eski' : away ? 'Görünmüyor' :
      state === 'idle' ? duration(item.idleFor) + ' hareketsiz' : 'Etkin';
    return { last, state, label, quiet };
  }

  function timeline(item) {
    const tr = element('tr', undefined, 'hm-history');
    const cell = element('td');
    cell.colSpan = 6;
    const list = element('ol');
    list.id = 'hm-log-' + item.id;
    list.setAttribute('aria-label', 'Sekme geçmişi #' + item.id);
    for (const event of [...item.events].reverse()) {
      const li = element('li');
      const text = event.path + (event.target ? ' → ' + event.target : '');
      li.append(element('time', when(event.at)), element('strong', labels[event.kind] || 'Hareket'), element('span', text));
      list.append(li);
    }
    cell.append(element('strong', 'Son hareketler · En yeni üstte'), list);
    if (!item.events.length) cell.append(element('p', 'Bu aralıkta olay yok.'));
    tr.append(cell);
    return tr;
  }

  function render() {
    if (!data) return;
    const focusId = document.activeElement?.dataset?.session;
    const logTop = rows.querySelector('ol')?.scrollTop || 0;
    const counts = { all: data.sessions.length, active: 0, idle: 0, away: 0 };
    const content = document.createDocumentFragment();
    for (const item of data.sessions) {
      const { last, state, label, quiet } = describe(item, data.now);
      counts[state]++;
      if (filter.value !== 'all' && filter.value !== state && !(filter.value === 'quiet' && quiet)) continue;
      const tr = element('tr');
      const user = element('td');
      const button = element('button', (opened === item.id ? '▾ ' : '▸ ') + '#' + item.id, 'button-link');
      button.type = 'button';
      button.dataset.session = item.id;
      button.setAttribute('aria-expanded', String(opened === item.id));
      if (opened === item.id) button.setAttribute('aria-controls', 'hm-log-' + item.id);
      user.append(button, element('small', sources[item.source] || 'Belirsiz'));
      const page = element('td', item.path, 'hm-path');
      page.append(element('small', 'Son bildirim ' + when(item.seen)));
      const depth = element('td', '%' + item.scroll);
      const progress = element('progress');
      progress.max = 100;
      progress.value = item.scroll;
      progress.setAttribute('aria-label', 'Kaydırma derinliği');
      depth.append(progress);
      const action = element('td');
      action.append(element('span', label, 'hm-state hm-' + state),
        element('small', quiet ? 'Etkileşim görünmedi' : last ? labels[last.kind] + ' · ' + when(last.at) : 'Bildirim alındı'));
      tr.append(user, page, element('td', duration(item.active)), element('td', duration(item.idle)), depth, action);
      content.append(tr);
      if (item.id === opened) content.append(timeline(item));
    }
    if (!content.childNodes.length) {
      const empty = element('td', data.sessions.length ? 'Bu filtreye uyan sekme yok.' :
        'Henüz izin veren bir sekmeden hareket gelmedi. Temel sayaç ayrı çalışır.', 'hm-empty');
      empty.colSpan = 6;
      const tr = element('tr');
      tr.append(empty);
      content.append(tr);
    }
    rows.replaceChildren(content);
    const list = rows.querySelector('ol');
    if (list) list.scrollTop = logTop;
    if (focusId) Array.from(rows.querySelectorAll('button')).find(b => b.dataset.session === focusId)?.focus({ preventScroll: true });
    root.querySelectorAll('[data-count]').forEach(el => { el.textContent = counts[el.dataset.count]; });
    const c = data.choices;
    const choice = (name, yes, no) => {
      const line = element('div');
      const total = yes + no;
      const pct = count => (100 * count / total).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
      line.append(element('strong', name), element('span', total ?
        yes + ' kabul (%' + pct(yes) + ') · ' + no + ' ret (%' + pct(no) + ')' : 'Henüz bildirim yok'));
      return line;
    };
    root.querySelector('#hm-choices').replaceChildren(choice('Kullanım hareketleri', c.accepted, c.rejected),
      choice('Yol Tarifi haritası', c.mapAccepted, c.mapRejected));
  }

  async function refresh() {
    if (pending || document.hidden || paused) return;
    pending = true;
    try {
      const response = await fetch(root.dataset.url, {
        method: 'POST', credentials: 'same-origin', mode: 'same-origin', cache: 'no-store',
        signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ action: 'hu_activity_snapshot', nonce: root.dataset.nonce }),
      });
      const result = await response.json();
      if (!response.ok || result.success !== true || !Array.isArray(result.data?.sessions)) throw Error();
      if (paused || document.hidden) return;
      data = result.data;
      render();
      status.textContent = 'Güncellendi · ' + when(data.now) + ' TSİ';
      status.removeAttribute('data-error');
    } catch {
      if (!paused) {
        status.textContent = 'Veriler güncellenemedi. Sayfayı yenileyin.';
        status.dataset.error = 'true';
      }
    } finally {
      pending = false;
    }
  }
  rows.addEventListener('click', event => {
    const id = event.target.closest('button')?.dataset.session;
    if (!id) return;
    opened = id === opened ? '' : id;
    render();
  });
  filter.addEventListener('change', () => { opened = ''; render(); });
  pause.addEventListener('click', () => {
    paused = !paused;
    pause.textContent = paused ? 'Sürdür' : 'Duraklat';
    status.textContent = paused ? 'Güncelleme duraklatıldı' : 'Yükleniyor…';
    if (!paused) refresh();
  });
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 5000);
  refresh();
})();
