import { el, icon, btn, $, modal, dialogHeader, dismiss } from './ui.js';
import { config, resetConfig, languages } from './editor.js';
import { desktop, call } from './io.js';
function defaultSection() {
  const status = el('div', 'assoc-status'), list = el('div', 'assoc-list');
  status.setAttribute('role', 'status');
  list.hidden = true;
  list.id = 'dizeTypes';
  const label = el('span', '', 'Dosya türleri');
  const toggle = btn('assoc-toggle row', '', () => {
    list.hidden = !list.hidden;
    toggle.setAttribute('aria-expanded', String(!list.hidden));
  }, label, icon('chevron-down', 14));
  toggle.setAttribute('aria-controls', list.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.hidden = true;
  const choose = btn('action-button primary', '', () => check(true), 'Windows’ta ayarla', icon('external-link', 14));
  const reload = btn('btn', 'Varsayılanları yeniden kontrol et', () => check(false), icon('refresh-cw', 15));
  const section = el('section', 'default-app',
    el('div', 'assoc-title row', icon('file-cog', 17), 'Varsayılan uygulama'),
    el('div', 'assoc-note', desktop ?
      'Dize’yi Windows’un uygulama listesine ekleyin. Ardından .txt, .md veya .json gibi dosya türleri için Dize’yi seçin.' :
      'Metin ve kod dosyaları için Dize.exe’yi çalıştırın ve buradan Windows ayarlarını açın.'),
    desktop ? el('div', 'assoc-actions row', choose, reload, el('span', 'grow'), toggle) : null,
    list, status);
  let busy = false;
  async function check(configure = false) {
    if (!desktop || busy) return;
    busy = choose.disabled = reload.disabled = true;
    try {
      const state = await call(configure ? 'setDefaults' : 'defaults');
      if (!section.isConnected) return;
      list.replaceChildren(...state.types.map(type => {
        const current = state.selected.includes(type);
        const item = el('span', current ? 'current' : '', (current ? '✓ ' : '') + type);
        if (current) item.title = 'Dize ile açılıyor';
        return item;
      }));
      toggle.hidden = false;
      label.textContent = 'Dosya türleri (' + state.types.length + ')';
      status.classList.toggle('warn', state.error);
      status.textContent = state.message || (state.selected.length ?
        state.selected.length + ' dosya türü bu Dize kopyasıyla açılıyor.' : '');
    } catch {
      status.classList.add('warn');
      status.textContent = 'Windows’a ulaşılamadı. Ayarlar → Uygulamalar → Varsayılan uygulamalar’ı açın.';
    } finally {
      busy = choose.disabled = reload.disabled = false;
    }
  }
  return { section, check };
}

export function settings(apply) {
  const defaults = defaultSection();
  const body = el('div', 'dialog-body'),
    contents = el('div', 'settings-contents scroll');
  const reset = btn(
    'text-btn',
    '',
    () => {
      resetConfig();
      draw();
      apply(true);
    },
    'Tercihleri sıfırla'
  );
  body.append(
    dialogHeader('Ayarlar', 'settings'),
    contents,
    el(
      'div',
      'modal-actions row',
      reset,
      el('span', 'grow'),
      btn('action-button primary', '', () => dismiss(), 'Tamam')
    )
  );
  function draw() {
    contents.replaceChildren();
    const group = el('div', 'choice-group row');
    for (const [val, label, sym] of [
      ['dark', 'Gece', 'moon'],
      ['light', 'Gündüz', 'sun'],
    ])
      group.append(
        btn(
          'choice row' + (config.theme === val ? ' chosen' : ''),
          '',
          () => {
            config.theme = val;
            draw();
            apply();
          },
          icon(sym, 15),
          label
        )
      );
    contents.append(el('div', 'setting row', el('span', 'grow', 'Görünüm'), group), defaults.section);
    for (const [name, title, min, max] of [
      ['font', 'Yazı boyutu', 10, 32],
      ['tab', 'Girinti genişliği', 1, 8],
    ]) {
      const value = el('span', 'number');
      const set = (v, update = true) => {
        config[name] = Math.min(max, Math.max(min, v));
        value.textContent = config[name] + (name === 'font' ? ' px' : '');
        less.disabled = config[name] === min;
        more.disabled = config[name] === max;
        if (update) apply(name === 'tab');
      };
      const less = btn('btn', 'Azalt', () => set(config[name] - 1), icon('chevron-left', 15)),
        more = btn('btn', 'Artır', () => set(config[name] + 1), icon('chevron-right', 15));
      set(config[name], false);
      contents.append(
        el('div', 'setting row', el('span', 'grow', title), el('div', 'stepper row', less, value, more))
      );
    }
    for (const [name, title] of [
      ['spaces', 'Sekme yerine boşluk ekle'],
      ['wrap', 'Uzun satırları kaydır'],
      ['numbers', 'Satır numaraları'],
      ['minimap', 'Kod haritası'],
      ['guides', 'Girinti kılavuzları'],
      ['folding', 'Kod katlama'],
      ['colors', 'Satır içi renk kutuları'],
      ['whitespace', 'Boşluk karakterlerini göster'],
      ['suggest', 'Otomatik öneriler'],
      ['sampleAtStart', 'Açılışta örnek projeyi göster'],
    ]) {
      const toggle = btn(
        'switch',
        title,
        () => {
          config[name] = !config[name];
          toggle.setAttribute('aria-checked', config[name]);
          apply(name === 'spaces');
        },
        el('span')
      );
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-checked', config[name]);
      contents.append(el('div', 'setting row', el('span', 'grow', title), toggle));
    }
  }
  draw();
  const done = modal('preferences', body, null, 'Dize ayarları');
  const refresh = () => defaults.check();
  refresh();
  window.addEventListener('focus', refresh);
  return done.finally(() => window.removeEventListener('focus', refresh));
}
export async function about() {
  const body = el('div', 'dialog-body');
  const logo = $('#brand svg').cloneNode(true);
  const name = el('div', 'about-logo row', logo, el('h1', '', 'Dize'), el('span', 'version', '1.2.1'));
  body.append(
    dialogHeader('Hakkında', 'info'),
    name,
    el('p', 'explanation', 'Metin ve kod düzenleyici · ' + (desktop ? 'Windows x64' : 'Tarayıcı sürümü')),
    el(
      'p',
      'explanation',
      `Monaco Editor 0.58.0 · ${languages.length} dil modu · xterm.js 6.0.0. Görsel ve videoları doğrudan sekmelerde açabilirsiniz. Komutlar ve yerel sunucular yalnızca Windows sürümünde, isteğiniz üzerine çalıştırılır.`
    ),
    el(
      'div',
      'modal-actions row',
      btn('text-btn', '', () => dismiss('notices'), 'Açık kaynak lisansları'),
      el('span', 'grow'),
      btn('action-button primary', '', () => dismiss(), 'Tamam')
    )
  );
  if ((await modal('about', body, null, 'Dize hakkında')) === 'notices') {
    const pre = $('#notices').content.cloneNode(true);
    const wrap = el(
      'div',
      'dialog-body',
      dialogHeader('Bileşen lisansları', 'book-open'),
      el('div', 'license scroll', pre)
    );
    return modal('wide', wrap, null, 'Bileşen lisansları');
  }
}
