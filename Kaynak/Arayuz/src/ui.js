import { icons } from 'dize:assets';
export const $ = (sel, root = document) => root.querySelector(sel);
export const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export const displayName = s => String(s).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '�');
export function el(tag, cls = '', ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children.filter(c => c != null));
  return node;
}
export function icon(name, size = 16, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', size);
  s.setAttribute('height', size);
  s.setAttribute('class', 'ui-icon ' + cls);
  s.setAttribute('aria-hidden', 'true');
  // Yalnızca derleyicinin Lucide paketinden seçtiği sabit SVG çizgileri.
  s.innerHTML = icons[name] || icons.file;
  return s;
}
export function btn(cls, title, fn, ...children) {
  const b = el('button', cls, ...children);
  b.type = 'button';
  if (title) {
    b.title = title;
    b.setAttribute('aria-label', title);
  }
  if (fn) b.addEventListener('click', fn);
  return b;
}
export function fillIcons() {
  for (const elem of all('[data-icon]')) {
    const svg = icon(
      elem.dataset.icon,
      elem.dataset.size ||
        (elem.classList.contains('rail-btn') ? 22 : elem.closest('.top-controls') ? 18 : 16)
    );
    if (elem.tagName === 'I') elem.replaceWith(svg);
    else elem.prepend(svg);
    if (elem.title && !elem.hasAttribute('aria-label')) elem.setAttribute('aria-label', elem.title);
  }
  $('#logoBig').append($('#brand svg').cloneNode(true));
}
const badges = {
  js: ['JS', 'js'],
  mjs: ['JS', 'js'],
  cjs: ['JS', 'js'],
  ts: ['TS', 'ts'],
  go: ['GO', 'go'],
  cs: ['C#', 'violet'],
  c: ['C', 'cyan'],
  cpp: ['C+', 'blue'],
  hpp: ['H+', 'blue'],
  php: ['php', 'violet'],
  rs: ['Rs', 'orange'],
  log: ['≡', 'muted'],
};
const types = {
  html: 'code-xml coral',
  htm: 'code-xml coral',
  xml: 'code-xml coral',
  jsx: 'atom cyan',
  tsx: 'atom blue',
  vue: 'code-xml mint',
  svelte: 'code-xml coral',
  css: 'hash blue',
  scss: 'hash pink',
  less: 'hash cyan',
  sass: 'hash pink',
  json: 'braces gold',
  jsonc: 'braces gold',
  svg: 'image orange',
  ...Object.fromEntries(['m4v', 'mp4', 'webm', 'mov', 'ogv', 'mkv', 'avi'].map(s => [s, 'film pink'])),
  md: 'book-open blue',
  mdx: 'book-open cyan',
  txt: 'file-text muted',
  sh: 'square-terminal mint',
  bat: 'square-terminal mint',
  ps1: 'square-terminal blue',
  ini: 'file-cog gold',
  yaml: 'file-cog violet',
  yml: 'file-cog violet',
  toml: 'file-cog orange',
  env: 'settings gold',
  gitignore: 'git-compare coral',
  gitconfig: 'git-compare coral',
  java: 'coffee coral',
  sql: 'database gold',
  kt: 'file-code-2 violet',
  rb: 'diamond coral',
  lua: 'file-code-2 blue',
  csv: 'brackets mint',
};
export function ext(name = '') {
  return name.toLowerCase().split('.').at(-1);
}
export function fileIcon(name, lang) {
  const ex =
    lang && lang !== 'plaintext'
      ? {
          javascript: 'js',
          typescript: 'ts',
          javascriptreact: 'jsx',
          typescriptreact: 'tsx',
          python: 'py',
          csharp: 'cs',
          markdown: 'md',
          shell: 'sh',
          ruby: 'rb',
          rust: 'rs',
          powershell: 'ps1',
        }[lang] || lang
      : ext(name);
  const key = ['tsx', 'jsx', 'svg', 'mdx', 'gitignore'].includes(ext(name)) ? ext(name) : ex;
  if (Object.hasOwn(badges, key)) {
    const [label, color] = badges[key];
    return el('span', 'filebadge ' + color, label);
  }
  if (key === 'py') {
    const p = el('span', 'python');
    p.append(el('i', 'py-a'), el('i', 'py-b'));
    return p;
  }
  const [type, color] = (
    Object.hasOwn(types, key)
      ? types[key]
      : ['png', 'jpg', 'ico', 'gif', 'webp', 'jpeg', 'bmp', 'avif', 'jfif', 'pjpeg', 'apng'].includes(key)
        ? 'file-image pink'
        : name.toLowerCase() === 'dockerfile'
          ? 'box blue'
          : 'file muted'
  ).split(' ');
  return icon(type, 16, 'fileicon ' + color);
}
export function shortcut(text) {
  return el('kbd', 'shortcut', text.replace(/\+(?!$)/g, ' '));
}
let toastTimer;
export function toast(text, style = 'ok', duration = 3500) {
  const wrap = $('#notice');
  clearTimeout(toastTimer);
  if (!text) {
    wrap.replaceChildren();
    return;
  }
  const box = el(
    'div',
    'toast row ' + style,
    icon(style === 'error' ? 'circle-alert' : style === 'ok' ? 'circle-check' : 'info', 18),
    el('span', '', text),
    btn('btn', 'Kapat', () => toast(''), icon('x', 15))
  );
  wrap.replaceChildren(box);
  toastTimer = setTimeout(() => wrap.replaceChildren(), duration);
}
export function reportError(e) {
  if (e?.name === 'AbortError' || e?.name === 'Canceled' || !e) return;
  let text = e.message || String(e);
  switch (e.name) {
    case 'NotAllowedError':
      text = 'Erişim izni verilmedi. Dosya izinlerini kontrol edin veya Farklı Kaydet’i kullanın.';
      break;
    case 'NotFoundError':
      text = 'Dosya bulunamadı. Taşınmış veya silinmiş olabilir.';
      break;
    case 'SecurityError':
      text = 'Bu pencerede dosya erişimine izin verilmiyor. Dize’yi ayrı bir pencerede açın.';
      break;
  }
  toast(text, 'error', 6800);
}
export function attempt(fn) {
  return (...args) => {
    try {
      Promise.resolve(fn(...args)).catch(reportError);
    } catch (e) {
      reportError(e);
    }
  };
}
export function empty(iconName, text, hint = '') {
  return el('div', 'empty', icon(iconName, 25), el('strong', '', text), hint ? el('span', '', hint) : null);
}

const popup = $('#menuPopup');
let popupAnchor = null,
  menuOrigin;
export function menuOpen() {
  return !popup.hidden;
}
export function closeMenu(refocus = false) {
  if (popup.hidden) return;
  popup.hidden = true;
  popupAnchor?.classList.remove('pressed');
  popupAnchor = null;
  if (refocus && menuOrigin?.isConnected) menuOrigin.focus({ preventScroll: true });
  popup.replaceChildren();
}
export function menu(anchor, items, at) {
  if (anchor === popupAnchor && menuOpen() && !at) {
    closeMenu(true);
    return;
  }
  if (!menuOpen()) menuOrigin = document.activeElement;
  closeMenu();
  popupAnchor = anchor;
  anchor?.classList.add('pressed');
  for (const item of items) {
    if (!item) {
      popup.append(el('div', 'separator'));
      continue;
    }
    const { name, run, ico, key, disabled, checked } = item;
    const b = btn(
      'menu-item row',
      '',
      attempt(() => {
        closeMenu();
        return run?.();
      }),
      checked || ico ? icon(checked ? 'check' : ico, 16) : el('span', 'reserve'),
      el('span', 'menu-label', name),
      key ? shortcut(key) : null
    );
    b.disabled = !!disabled;
    b.setAttribute('role', 'menuitem');
    if (item.id) b.dataset.command = item.id;
    popup.append(b);
  }
  const r = anchor?.getBoundingClientRect();
  popup.hidden = false;
  popup.style.left = '0px';
  popup.style.top = '0px';
  popup.scrollTop = 0;
  const w = popup.offsetWidth,
    h = popup.offsetHeight;
  popup.style.left = clamp(at?.x ?? r.left, 6, innerWidth - w - 6) + 'px';
  let y = at?.y ?? r.bottom + 4;
  if (!at && y + h > innerHeight - 6 && r.top > h) y = r.top - h - 3;
  popup.style.top = clamp(y, 6, innerHeight - h - 6) + 'px';
  if (!at && (anchor?.closest('#menus') || anchor?.id === 'mobileMenu'))
    popup.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}
export function menuKeys(e) {
  if (!menuOpen()) return false;
  if (e.key === 'Escape') {
    closeMenu(true);
    return true;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    let a = all('button:not(:disabled)', popup);
    const i = a.indexOf(document.activeElement);
    a[
      i < 0
        ? e.key === 'ArrowDown'
          ? 0
          : a.length - 1
        : (i + (e.key === 'ArrowDown' ? 1 : -1) + a.length) % a.length
    ]?.focus();
    return true;
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && popupAnchor?.parentElement?.id === 'menus') {
    const a = all('button', popupAnchor.parentElement);
    a[(a.indexOf(popupAnchor) + (e.key === 'ArrowRight' ? 1 : -1) + a.length) % a.length]?.click();
    return true;
  }
  if (e.key === 'Tab') {
    closeMenu(true);
    return true;
  }
  if (e.key === 'Enter' || e.key === ' ') return false;
  if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) closeMenu(true);
  return false;
}
document.addEventListener(
  'pointerdown',
  e => {
    if (menuOpen() && !popup.contains(e.target) && !popupAnchor?.contains(e.target)) closeMenu();
  },
  true
);
window.addEventListener('resize', () => closeMenu());
window.addEventListener('blur', () => closeMenu());

const dlg = $('#dialog');
let finish = null;
export const modalOpen = () => dlg.open;
export function dismiss(value) {
  finish?.(value);
}
export function modal(cls, content, focus, aria) {
  closeMenu();
  dismiss();
  const prev = document.activeElement;
  return new Promise(resolve => {
    dlg.className = cls;
    dlg.replaceChildren(content);
    dlg.setAttribute('aria-label', aria || 'Dize');
    finish = value => {
      finish = null;
      dlg.close();
      dlg.replaceChildren();
      dlg.oncancel = null;
      dlg.onpointerdown = null;
      if (prev?.isConnected) prev.focus({ preventScroll: true });
      resolve(value);
    };
    dlg.oncancel = e => {
      e.preventDefault();
      dismiss();
    };
    dlg.onpointerdown = e => {
      if (e.target === dlg) {
        const r = dlg.getBoundingClientRect();
        if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom)
          dismiss();
      }
    };
    dlg.showModal();
    dlg.scrollTop = 0;
    (focus || $('button:not(:disabled)', dlg))?.focus({ preventScroll: true });
  });
}
export function dialogHeader(title, ico) {
  return el(
    'div',
    'dialog-header row',
    ico ? icon(ico, 19) : null,
    el('h2', '', title),
    el('span', 'grow'),
    btn('btn', 'Kapat', () => dismiss(), icon('x', 18))
  );
}
export function ask(title, desc, choices, ico = 'circle-alert') {
  const buttons = el('div', 'modal-actions row');
  let primary;
  for (const [text, answer, cls] of choices) {
    let c = btn('action-button ' + (cls || ''), '', () => dismiss(answer), text);
    if (cls === 'primary') primary = c;
    buttons.append(c);
  }
  return modal(
    'prompt',
    el('div', 'dialog-body', dialogHeader(title, ico), el('p', 'explanation', desc), buttons),
    primary || buttons.firstChild,
    title
  );
}
export const fold = s =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replaceAll('ı', 'i');
function score(s, q) {
  let pos = s.indexOf(q);
  if (pos >= 0) return -10000 + pos;
  let cursor = -1,
    points = 0;
  for (const c of q) {
    const next = s.indexOf(c, cursor + 1);
    if (next < 0) return Infinity;
    points += (next - cursor - 1) ** 1.3;
    cursor = next;
  }
  return points;
}
// Birleştirilmiş seçici: dosyalar, simgeler, satırlar, diller ve uygulama komutları.
export function picker(label, initial = [], opts = {}) {
  const input = el('input', 'palette-input');
  input.placeholder = label;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', label);
  input.value = opts.value || '';
  const line = el(
    'div',
    'pick-line row',
    icon(opts.icon || 'search', 18),
    input,
    btn('esc', 'Kapat', () => dismiss(), 'Esc')
  );
  const list = el('div', 'pick-list scroll');
  list.setAttribute('role', 'listbox');
  const hint = el(
    'div',
    'pick-hint row',
    icon('arrow-up', 13),
    icon('arrow-down', 13),
    'Gezin',
    icon('corner-down-left', 13),
    'Seç',
    el('span', 'grow'),
    el('span', 'pick-desc', opts.hint || '')
  );
  const content = el('div', 'pick-container', line, list, hint);
  let available = initial,
    rows = [],
    selected = 0;
  function select(i) {
    if (!rows.length) return;
    list.children[selected]?.classList.remove('active');
    selected = (i + rows.length) % rows.length;
    const node = list.children[selected];
    node?.classList.add('active');
    node?.scrollIntoView({ block: 'nearest' });
  }
  function update() {
    const text = input.value.trim(),
      q = fold(text);
    rows = opts.generate
      ? opts.generate(text)
      : q
        ? available
            .map(item => ({ item, rank: score(fold(item.search || item.name), q) }))
            .filter(x => isFinite(x.rank))
            .sort((a, b) => a.rank - b.rank)
            .map(x => x.item)
        : available;
    rows = rows.slice(0, 160);
    list.replaceChildren();
    selected = 0;
    rows.forEach((item, i) => {
      const node = btn(
        'pick-item row',
        '',
        () => dismiss(item),
        item.art ? item.art() : icon(item.ico || opts.itemIcon || 'file', 16),
        el('span', 'pick-name', item.name),
        item.detail ? el('span', 'pick-detail', item.detail) : null,
        el('span', 'grow'),
        item.key ? shortcut(item.key) : null,
        item.active ? icon('check', 16) : null
      );
      node.tabIndex = -1;
      node.setAttribute('role', 'option');
      node.onpointermove = () => {
        if (i !== selected) select(i);
      };
      list.append(node);
    });
    if (rows.length) select(0);
    else list.append(el('p', 'empty-text', opts.empty || 'Eşleşme bulunamadı.'));
    list.scrollTop = 0;
  }
  input.addEventListener('input', update);
  content.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && rows[selected]) {
      e.preventDefault();
      dismiss(rows[selected]);
    } else if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) {
      e.preventDefault();
      select(selected + { ArrowUp: -1, ArrowDown: 1, PageUp: -7, PageDown: 7 }[e.key]);
    }
  };
  update();
  const p = modal('pick-dialog', content, input, label);
  input.select();
  if (opts.load)
    attempt(async () => {
      const rest = await opts.load(() => input.isConnected);
      if (!input.isConnected) return;
      available = rest.items;
      $('.pick-desc', hint).textContent = rest.hint || '';
      update();
    })();
  return p;
}
