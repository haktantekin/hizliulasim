const storageKey = 'hizliulasim:offline-transit-route:v1';
const section = document.getElementById('saved-route');
const plannerLink = document.getElementById('planner-link');
const routeNotice = document.getElementById('route-notice');
const routeSteps = document.getElementById('route-steps');
const numberFormat = new Intl.NumberFormat('tr-TR');
const dateFormat = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

function isText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function isStop(value) {
  return value && isText(value.name) && (value.code === undefined || isText(value.code));
}

function isStep(value) {
  if (!value) return false;
  if (value.kind === 'walk') return isCount(value.durationMinutes) && (value.target === undefined || isText(value.target));
  return value.kind === 'ride' && isText(value.lineCode) && isCount(value.stopCount)
    && (value.headsign === undefined || isText(value.headsign)) && isStop(value.board) && isStop(value.alight);
}

function readRoute() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.version === 1 && isText(saved.origin) && isText(saved.destination)
        && isText(saved.savedAt) && Number.isFinite(Date.parse(saved.savedAt))
        && isCount(saved.durationMinutes) && isCount(saved.walkingMinutes) && isCount(saved.transferCount)
        && Array.isArray(saved.steps) && saved.steps.length && saved.steps.every(isStep)) return saved;
  } catch {
    // A blocked store or an invalid record is handled like an empty route.
  }
  return null;
}

function appendText(container, tagName, text) {
  const element = document.createElement(tagName);
  element.textContent = text;
  container.append(element);
  return element;
}

function appendField(list, label, text, code) {
  appendText(list, 'dt', label);
  const value = appendText(list, 'dd', text);
  if (code) appendText(value, 'span', `Kod ${code}`).className = 'code';
}

function renderSteps(steps) {
  const items = document.createDocumentFragment();
  let hasRidden = false;
  for (const step of steps) {
    const item = document.createElement('li');
    item.className = 'card';
    if (step.kind === 'walk') {
      item.classList.add('walk');
      const minutes = `${numberFormat.format(step.durationMinutes)} dk yürü`;
      appendText(item, 'h3', step.target ? `${step.target} · ${minutes}` : minutes);
    } else {
      appendText(item, 'h3', `${hasRidden ? 'Aktarma' : 'Biniş'} · ${step.lineCode}`);
      const details = document.createElement('dl');
      appendField(details, 'Biniş', step.board.name, step.board.code);
      if (step.headsign) appendField(details, 'Yön', step.headsign);
      appendField(details, 'Kaç durak', `${numberFormat.format(step.stopCount)} durak`);
      appendField(details, 'İniş', step.alight.name, step.alight.code);
      item.append(details);
      hasRidden = true;
    }
    items.append(item);
  }
  routeSteps.replaceChildren(items);
}

function render() {
  const saved = readRoute();
  plannerLink.hidden = !navigator.onLine;
  section.hidden = !saved;
  routeNotice.hidden = Boolean(saved);
  if (!saved) {
    routeNotice.textContent = 'Bu cihazda kayıtlı rota bulunamadı.';
    routeSteps.replaceChildren();
    return;
  }

  document.getElementById('route-name').textContent = `${saved.origin} → ${saved.destination}`;
  document.getElementById('route-summary').textContent = [
    `${numberFormat.format(saved.durationMinutes)} dk`,
    `${numberFormat.format(saved.walkingMinutes)} dk yürüme`,
    saved.transferCount === 0 ? 'Aktarmasız' : `${numberFormat.format(saved.transferCount)} aktarma`,
  ].join(' · ');
  document.getElementById('route-saved-at').textContent = `Kaydedildi · ${dateFormat.format(new Date(saved.savedAt))}`;
  renderSteps(saved.steps);
}

document.getElementById('delete-route').addEventListener('click', () => {
  if (!window.confirm('Bu cihazdaki kayıtlı rota silinsin mi?')) return;
  try {
    localStorage.removeItem(storageKey);
  } catch {
    routeNotice.textContent = 'Kayıt silinemedi.';
    routeNotice.hidden = false;
    return;
  }
  render();
});

window.addEventListener('online', render);
window.addEventListener('offline', render);
window.addEventListener('storage', (event) => {
  if (event.key === storageKey || event.key === null) render();
});
render();
