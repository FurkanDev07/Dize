import { call } from './io.js';
import { btn, displayName, el, fileIcon, icon } from './ui.js';

// Pencere başına tek tarama. Kullanıcının seçtiği ortam, açık sunucuları
// değiştirmeden yeni oturumlar için geçerli olur. Disk yolu komuta çevrilmez.
export function makePython() {
  const observers = new Set();
  const state = { current: null, pending: false, checked: false, error: '' };
  const changed = () => observers.forEach(fn => fn());
  async function scan(manual = false) {
    if (state.pending) return;
    state.pending = true;
    state.error = '';
    changed();
    try {
      const item = await call(manual ? 'pythonChoose' : 'pythonDetect');
      if (item || !manual) state.current = item;
    } catch (err) {
      if (!manual) state.current = null;
      state.error = err.message || 'Python denetlenemedi. Yeniden deneyin.';
    } finally {
      state.pending = false;
      state.checked = true;
      changed();
    }
  }
  function watch(fn) {
    observers.add(fn);
    fn();
    return () => observers.delete(fn);
  }
  return { state, scan, watch, ensure: () => { if (!state.checked && !state.pending) scan(); } };
}

export function pythonBadge(python, open) {
  const name = el('span', 'ell');
  const badge = btn('runtime-badge row', 'Python sunucusu', open, fileIcon('sunucu.py'), name);
  python.watch(() => {
    const { current, pending } = python.state;
    name.textContent = pending ? 'Python aranıyor…' : current ? `Python ${current.version}` : 'Python seç';
    badge.title = current ? displayName(current.executable) : 'Python yorumlayıcısını denetle veya seç';
    badge.setAttribute('aria-label', name.textContent);
  });
  return badge;
}

export function interpreterBox(python, update) {
  const status = el('strong', 'ell');
  const source = el('span', 'runtime-source');
  const location = el('div', 'runtime-path ell');
  const indicator = el('span', 'runtime-indicator');
  const alert = el('div', 'form-error');
  const label = el('span', '');
  const pick = btn('runtime-pick row', 'Python yorumlayıcısını seç', () => python.scan(true), label, icon('folder-open', 15));
  const refresh = btn('panel-control', 'Python’u yeniden tara', () => python.scan(), icon('refresh-cw', 15));
  const line = el('div', 'runtime-line row', indicator, status, source, el('span', 'grow'), refresh, pick);
  const box = el('div', 'runtime-box', line, location, alert);
  box.id = 'pythonBox';
  pick.id = 'pythonPick';
  refresh.id = 'pythonRefresh';
  status.setAttribute('role', 'status');
  alert.setAttribute('role', 'alert');
  const release = python.watch(() => {
    const { current, pending, error } = python.state;
    box.dataset.state = pending ? 'checking' : current ? 'ready' : 'missing';
    box.setAttribute('aria-busy', String(pending));
    indicator.replaceChildren(icon(pending ? 'refresh-cw' : current ? 'circle-check' : 'circle-alert', 16));
    status.textContent = pending ? 'Python denetleniyor…' : current ? `Python ${current.version}` : 'Python bulunamadı';
    source.hidden = !current || pending;
    source.textContent = current?.source || '';
    location.classList.toggle('is-path', !!current && !pending);
    location.textContent = pending
      ? 'Bilgisayardaki Python 3 kurulumu kontrol ediliyor.'
      : current ? displayName(current.executable) : 'Python 3.8 veya üstünü kurun ya da python.exe dosyasını seçin.';
    location.title = location.textContent;
    alert.textContent = error;
    label.textContent = current ? 'Değiştir' : 'Python seç';
    pick.disabled = refresh.disabled = pending;
    update();
  });
  return { box, release };
}
