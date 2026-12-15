import { el, icon, btn, fileIcon, $, displayName, attempt, reportError, empty } from './ui.js';
import * as io from './io.js';
// Dizinler ihtiyaç oldukça yüklenir. Açık dosyaları iki kez döndürme;
// aramada diskteki içerik yerine düzenlenmekte olan metni kullan.
export async function collect({ tabs, root, alive, limit = 4000 }) {
  const items = tabs.map(doc => ({ doc, ref: doc.ref })),
    ids = new Set(items.map(x => x.ref.key));
  if (!root) return { items };
  let limited = false,
    unread = 0,
    seen = 0;
  const dirs = [root];
  outer: for (const dir of dirs) {
    if (!alive()) return null;
    if (++seen > 380) {
      limited = true;
      break;
    }
    let children;
    try {
      children = await io.childrenOf(dir);
    } catch {
      unread++;
      continue;
    }
    if (dir.limited) limited = true;
    for (const ref of children) {
      if (!alive()) return null;
      if (ref.kind === 'dir') {
        if (!io.shouldSkip(ref)) dirs.push(ref);
        continue;
      }
      if (ids.has(ref.key)) continue;
      if (items.length >= limit) {
        limited = true;
        break outer;
      }
      ids.add(ref.key);
      items.push({ ref });
    }
  }
  return { items, limited, unread };
}
function findLines(text, query, sensitive, word, limit) {
  const normalize = s => s.replace(/[İIı]/g, 'i').toLowerCase();
  const needle = sensitive ? query : normalize(query),
    matches = [];
  const isWord = c => c && /[\p{L}\p{N}_]/u.test(c);
  let line = 1,
    start = 0,
    found = 0;
  while (start <= text.length && found < limit) {
    const next = text.indexOf('\n', start);
    let original = text.slice(start, next === -1 ? text.length : next);
    if (original.endsWith('\r')) original = original.slice(0, -1);
    const haystack = sensitive ? original : normalize(original);
    let pos = 0,
      hits = [];
    while (pos < haystack.length && found < limit) {
      pos = haystack.indexOf(needle, pos);
      if (pos === -1) break;
      if (!word || (!isWord(haystack[pos - 1]) && !isWord(haystack[pos + needle.length]))) {
        hits.push(pos);
        found++;
      }
      pos += needle.length;
    }
    if (hits.length) matches.push({ text: original, hits, line });
    if (next === -1) break;
    start = next + 1;
    line++;
  }
  return { found, matches };
}
function resultGroup(ref, result, q, go) {
  const group = el('div', 'hit-group');
  const rows = el('div', 'hit-lines');
  const head = btn(
    'row hit-file',
    io.pathOf(ref),
    () => {
      rows.hidden = !rows.hidden;
      head.classList.toggle('collapsed', rows.hidden);
    },
    icon('chevron-down', 14, 'fold'),
    fileIcon(ref.name),
    el('span', 'ell', displayName(ref.name)),
    el('span', 'grow'),
    el('span', 'count', String(result.found))
  );
  for (const { text, hits, line } of result.matches) {
    for (const pos of hits) {
      const room = Math.max(
        5,
        Math.min(25, Math.floor(($('#side').clientWidth - 63) / 7.2) - Math.min(q.length, 10) - 6)
      );
      const prefix = (pos > room ? '…' : '') + text.slice(Math.max(0, pos - room), pos).trimStart();
      const mark = el('mark', '', text.slice(pos, pos + q.length));
      const lineEl = el('span', 'ell', prefix, mark, text.slice(pos + q.length, pos + q.length + 85));
      const b = btn(
        'row hit-line',
        `${line}: ${text.slice(0, 260)}`,
        attempt(() => go(line, pos + 1, q.length)),
        el('span', 'hit-num', String(line)),
        lineEl
      );
      rows.append(b);
    }
  }
  group.append(head, rows);
  return group;
}
export function makeSearch(context, go) {
  const input = $('#query'),
    status = $('#searchStatus'),
    out = $('#results');
  let id = 0,
    timer;
  function stop() {
    clearTimeout(timer);
    id++;
  }
  function reset() {
    out.replaceChildren(
      empty('search-code', 'Metin arayın', 'Açık dosyalarda ve proje klasöründe arama yapın.')
    );
    status.textContent = '';
  }
  async function search(userId) {
    const alive = () => userId === id;
    const q = input.value;
    if (!q) {
      reset();
      return;
    }
    const sensitive = $('#matchCase').classList.contains('on'),
      word = $('#matchWord').classList.contains('on');
    status.textContent = 'Aranıyor…';
    out.replaceChildren();
    const { root, tabs } = context();
    const data = await collect({ tabs, root, alive, limit: 800 });
    if (!alive() || !data) return;
    let { items, limited, unread = 0 } = data;
    let total = 0,
      files = 0,
      bytes = 0,
      i = 0;
    for (const { doc, ref } of items) {
      if (!alive()) return;
      if (total >= 400 || bytes >= 24 * 1024 * 1024) {
        limited = true;
        break;
      }
      if ((doc && !doc.model) || (!doc && io.shouldSkip(ref))) {
        unread++;
        continue;
      }
      let text;
      try {
        text = doc ? doc.model.getValue() : (await io.read(ref, true)).text;
      } catch {
        unread++;
        continue;
      }
      if (!alive()) return;
      bytes += text.length;
      const result = findLines(text, q, sensitive, word, 400 - total);
      if (result.found) {
        total += result.found;
        files++;
        out.append(resultGroup(ref, result, q, (line, col, length) => go(doc, ref, line, col, length)));
        if (total >= 400) limited = true;
      }
      if (++i % 16 === 0) {
        status.textContent = `${i} dosya tarandı…`;
        await new Promise(r => setTimeout(r, 0));
      }
    }
    if (!alive()) return;
    status.textContent =
      (files ? `${files} dosyada ${total} sonuç` : 'Eşleşme bulunamadı') +
      (limited ? ' · Sınıra ulaşıldı' : '') +
      (unread ? ` · ${unread} atlandı` : '');
    status.title =
      'En fazla 800 dosya ve 400 sonuç. İkili dosyalar ve açık olmayan 1 MiB üstü dosyalar atlanır.';
    if (!files)
      out.append(empty('file-search', 'Sonuç yok', 'Farklı bir metin veya arama seçeneği deneyin.'));
  }
  function run(delay = 0) {
    stop();
    const userId = id;
    timer = setTimeout(() => search(userId).catch(reportError), delay);
  }
  for (const s of ['#matchCase', '#matchWord'])
    $(s).onclick = e => {
      const b = e.currentTarget;
      b.setAttribute('aria-pressed', b.classList.toggle('on'));
      run();
      input.focus();
    };
  input.oninput = () => run(220);
  input.onkeydown = e => {
    if (e.key === 'Enter') run();
  };
  $('#searchAgain').onclick = () => run();
  $('#searchClear').onclick = () => {
    input.value = '';
    input.focus();
    run();
  };
  reset();
  return {
    stop,
    run,
    focus(str) {
      if (str && str.length < 180 && !/[\r\n]/.test(str)) input.value = str;
      run();
      input.focus();
      input.select();
    },
  };
}
