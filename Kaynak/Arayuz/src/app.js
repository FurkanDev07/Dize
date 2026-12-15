// Dize | Bağımsız metin ve kod düzenleyici
// İşçi sağlayıcısı ve Türkçe dil paketi, Monaco'dan önce kurulmalıdır.
import './engine.js';
import 'monaco-editor/nls/lang/tr';
import {
  monaco,
  config,
  persist,
  initMonaco,
  options,
  languages,
  languageLabel,
  detectLanguage,
  makeModel,
  symbolsFor,
  symbolIcon,
} from './editor.js';
import {
  $,
  all,
  btn,
  icon,
  el,
  clamp,
  displayName,
  fillIcons,
  fileIcon,
  attempt,
  reportError,
  toast,
  menu,
  menuOpen,
  closeMenu,
  menuKeys,
  modalOpen,
  modal,
  dismiss,
  dialogHeader,
  ask,
  picker,
  shortcut,
  empty,
} from './ui.js';
import * as io from './io.js';
import { format, svg, svgImage, readMedia, releaseMedia, mountMedia, mediaStatus } from './media.js';
import { collect, makeSearch } from './search.js';
import { settings, about } from './settings.js';
import { makeDevelopment } from './development.js';

const E = monaco.editor;
const panes = [],
  tabs = [];
const narrow = () => innerWidth < 780;
let development;
let working,
  root = null,
  panel = 'files',
  sidebar = !narrow(),
  bottom = false,
  focusMode = false,
  untitled = 0;
let nav = [],
  navIndex = -1,
  dragged = null,
  compare = null,
  split = false,
  splitPos = 0.5,
  search,
  ready = false;
let changeTimer,
  statusTask = 0,
  announceDirty = null,
  closing = false,
  treeRequested = 0;
const expanded = new Set(),
  actions = new Map();
const current = () => working?.doc;
const editor = () => working?.ed;
const nameOf = d => displayName(d.ref.name);
const languageOf = d => d.model?.getLanguageId();
const isDirty = d => d.model.getAlternativeVersionId() !== d.baseId || d.encoding !== d.baseEncoding;
const iconOf = d => fileIcon(d.ref.name, languageOf(d));
const isExample = x => x?.source === 'example';
function focusEditor() {
  if (!modalOpen() && !menuOpen())
    (compare?.view.getModifiedEditor() || working?.mediaView || editor())?.focus();
}
function autoHideSide() {
  if (narrow() && sidebar) showSide(false);
}
function historyAdd(doc) {
  if (!doc || nav[navIndex] === doc) return;
  nav.splice(navIndex + 1);
  nav.push(doc);
  if (nav.length > 160) nav.shift();
  navIndex = nav.length - 1;
}
function navigate(delta) {
  if (nav[navIndex + delta]) {
    navIndex += delta;
    activate(nav[navIndex], working, { record: false });
  }
}
function recordState() {
  const d = current();
  const any = tabs.some(t => t.dirty);
  const title = d
    ? `${d.dirty ? '● ' : ''}${nameOf(d)}${root ? ' — ' + displayName(root.name) : ''} — Dize`
    : 'Dize — Metin ve Kod Düzenleyici';
  if (document.title !== title) document.title = title;
  if (any !== announceDirty) {
    announceDirty = any;
    io.setDirty(any);
  }
}

// Her metin sekmesi bir Monaco modeline aittir. İki bölmede imleç ve kaydırma durumu bağımsızdır.
function makePane(index) {
  const host = $('#pane' + index),
    target = $('.editbox', host);
  const ed = E.create(target, { model: null, theme: 'dize-' + config.theme, ...options(host.clientWidth) });
  const pane = { ed, host, index, doc: null, trail: $('.trail', host), mode: 0 };
  panes.push(pane);
  ed.onDidFocusEditorWidget(() => {
    if (pane.doc && working !== pane && (index === 0 || split) && !compare) {
      working = pane;
      historyAdd(pane.doc);
      refresh();
    }
  });
  ed.onDidChangeCursorPosition(() => {
    if (working === pane) queueStatus();
    updateCrumbSymbol(pane);
  });
  ed.onDidChangeCursorSelection(() => {
    if (working === pane) queueStatus();
  });
  ed.onMouseDown(e => {
    const pos = e.target.position;
    if (pos && e.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS && e.event.altKey) {
      e.event.preventDefault();
      toggleMark(pane.doc, pos.lineNumber);
    }
  });
  const observer = new ResizeObserver(() => {
    const width = host.clientWidth;
    if (width < 2) return;
    const mode = width < 425 ? 1 : width < 620 ? 2 : width <= 710 ? 3 : 4;
    if (mode !== pane.mode) {
      pane.mode = mode;
      ed.updateOptions(options(width));
    }
  });
  observer.observe(host);
  return pane;
}
function assignDoc(pane, doc) {
  if (pane.doc === doc) return;
  if (pane.mediaView) {
    pane.mediaView.dispose();
    pane.mediaView = null;
  } else if (pane.doc?.model && !pane.doc.model.isDisposed())
    pane.doc.views[pane.index] = pane.ed.saveViewState();
  pane.doc = doc;
  $('.editbox', pane.host).hidden = !!doc?.media;
  pane.ed.setModel(doc?.media ? null : (doc?.model ?? null));
  if (doc?.media) {
    pane.mediaView = mountMedia(
      pane,
      doc,
      () => {
        if (working === pane || !pane.doc || compare) return;
        working = pane;
        historyAdd(doc);
        refresh();
      },
      queueStatus
    );
    return;
  }
  if (doc) {
    const state = doc.views[pane.index];
    if (state) pane.ed.restoreViewState(state);
    else if (doc.firstPosition) pane.ed.setPosition(doc.firstPosition);
    pane.ed.updateOptions({ ariaLabel: 'Düzenle: ' + nameOf(doc) });
  }
}
function activate(doc, pane = working, { record = true, focus = true, reveal = true } = {}) {
  if (!doc || !tabs.includes(doc)) return;
  exitDiff(false);
  working = pane;
  assignDoc(pane, doc);
  if (record) historyAdd(doc);
  if (reveal) for (const parent of io.ancestors(doc.ref).slice(0, -1)) expanded.add(parent.key);
  if (focus) autoHideSide();
  refresh();
  if (focus) focusEditor();
  if (reveal && sidebar && panel === 'files') $('.tree-item.active')?.scrollIntoView({ block: 'nearest' });
}
function jump(doc, line = 1, col = 1, length = 0, pane = working) {
  if (!doc || !tabs.includes(doc)) return;
  if (!doc.model) return;
  if (doc.media) swapPreview(doc, null);
  activate(doc, pane);
  const { lineNumber, column } = doc.model.validatePosition({ lineNumber: line, column: col });
  const end = Math.min(column + length, doc.model.getLineMaxColumn(lineNumber));
  pane.ed.setSelection(new monaco.Selection(lineNumber, column, lineNumber, end));
  pane.ed.revealPositionInCenterIfOutsideViewport({ lineNumber, column });
  focusEditor();
}
function toggleSplit(enabled = !split, keep = working) {
  if (enabled && (!current() || innerWidth < 650)) {
    if (current()) toast('Bölmek için pencereyi genişletin.', 'info');
    return;
  }
  if (enabled === split) return;
  exitDiff(false);
  split = enabled;
  $('#pane1').hidden = !enabled;
  $('#resizeSplit').hidden = !enabled;
  $('#panes').classList.toggle('divided', enabled);
  if (enabled) {
    const target = panes[1] || makePane(1),
      start = current();
    assignDoc(target, start);
    if (!start.media) target.ed.restoreViewState(working.ed.saveViewState());
    working = target;
  } else {
    if (keep?.index === 1 && keep.doc) {
      // Sağ bölmeyi tutarken medya konumunu/ölçeğini ilk bölmeye aktar.
      if (keep.doc.media) {
        const saved = keep.doc;
        assignDoc(keep, null);
        assignDoc(panes[0], null);
        saved.mediaStates[0] = { ...saved.mediaStates[1] };
        assignDoc(panes[0], saved);
      } else {
        assignDoc(panes[0], keep.doc);
        panes[0].ed.restoreViewState(keep.ed.saveViewState());
      }
    }
    working = panes[0];
    assignDoc(panes[1], null);
  }
  sizeColumns();
  refresh();
  focusEditor();
}
function openBeside(doc) {
  if (!doc) return;
  const from = working;
  if (!split) toggleSplit(true);
  if (!split) return;
  activate(doc, panes[1 - from.index]);
}
function setDirty(doc) {
  const next = isDirty(doc);
  if (doc.dirty === next) return;
  doc.dirty = next;
  recordState();
  renderTabs(false);
  updateActions();
  renderSide();
}
function addDocument(ref, record = { text: '', encoding: 'UTF-8' }) {
  const { text, encoding, stamp, mixed } = record;
  const lang = detectLanguage(ref.name, text);
  const model = makeModel(ref, text, lang);
  const doc = {
    ref,
    model,
    encoding,
    stamp,
    baseId: model.getAlternativeVersionId(),
    baseEncoding: encoding,
    base: model.getValue(),
    views: [],
    marks: [],
    dirty: false,
    saving: false,
    languagePicked: false,
    autoLanguage: lang,
  };
  if (isExample(ref) && ref.name === 'main.js')
    doc.firstPosition = { lineNumber: 12, column: model.getLineMaxColumn(12) };
  tabs.push(doc);
  model.onDidChangeContent(() => {
    doc.symbols = null;
    setDirty(doc);
    queueStatus();
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => {
      if (!tabs.includes(doc)) return;
      renderOutline();
      renderTrails();
      if (panel === 'bookmarks') renderBookmarks();
    }, 300);
  });
  if (mixed)
    toast('Satır sonları karışık. Kaydedildiğinde alt çubuktaki düzene dönüştürülecek.', 'info', 6500);
  if (encoding === 'Windows-1254')
    toast(
      'Dosya Türkçe Windows-1254 ile açıldı. Kodlamayı alt çubuktan değiştirebilirsiniz.',
      'info',
      6000
    );
  return doc;
}
function newFile(parent) {
  const ref = { name: `Adsız-${++untitled}`, source: 'untitled', kind: 'file', key: io.nextKey() };
  const doc = addDocument(ref);
  doc.suggestDir = parent?.kind === 'dir' ? parent : root;
  activate(doc);
}
async function findDocument(ref) {
  const exact = tabs.find(d => d.ref.key === ref.key);
  if (exact) return exact;
  if (ref.source === 'disk') for (const d of tabs) if (await io.sameRef(ref, d.ref)) return d;
  return null;
}
async function getDocument(ref) {
  let doc = await findDocument(ref);
  if (doc) return doc;
  // SVG normalde düzenlenebilir bir metin modeline de sahiptir. Büyük
  // SVG belgelerini, diğer görseller gibi metin sınırına takılmadan aç.
  if (svg(ref) && ref.source === 'disk' && ref.size == null) ref.size = (await ref.handle.getFile()).size;
  const binary = !!format(ref.name) && (!svg(ref) || ref.size > io.MAX);
  const record = binary ? await readMedia(ref) : await io.read(ref);
  doc = await findDocument(ref);
  if (doc) {
    if (binary) releaseMedia(record);
    return doc;
  }
  if (!ref.parent && root) {
    try {
      ref = (await io.attachToRoot(ref, root)) || ref;
    } catch {}
  }
  doc = tabs.find(d => d.ref.key === ref.key);
  if (doc) {
    if (binary) releaseMedia(record);
    return doc;
  }
  if (binary) {
    doc = { ref, model: null, media: record, dirty: false, saving: false, marks: [], views: [] };
    tabs.push(doc);
  } else {
    doc = addDocument(ref, record);
    if (svg(ref)) doc.media = svgImage(record.text);
  }
  return doc;
}
function swapPreview(doc, next) {
  if (compare?.doc === doc) exitDiff(false);
  const showing = panes.filter(p => p.doc === doc);
  for (const p of showing) assignDoc(p, null);
  releaseMedia(doc.media);
  doc.media = next;
  doc.mediaStates = [];
  for (const p of showing) assignDoc(p, doc);
  refresh();
  focusEditor();
}
function toggleSvg(doc = current()) {
  if (!doc?.model || !svg(doc.ref)) return;
  swapPreview(doc, doc.media ? null : svgImage(doc.model.getValue()));
}
async function openRef(ref, beside = false) {
  const seq = ++treeRequested;
  const doc = await getDocument(ref);
  if (seq !== treeRequested) {
    refresh();
    return;
  }
  if (beside && current()) openBeside(doc);
  else activate(doc);
}
async function loadSelection({ files = [], root: dir, warning }, sample = false) {
  if (!files?.length && !dir) {
    if (warning) toast(warning, 'error');
    return;
  }
  let opened = [],
    errors = [];
  if (dir) await io.childrenOf(dir);
  for (const ref of files.slice(0, 32)) {
    try {
      opened.push(await getDocument(ref));
    } catch (e) {
      errors.push(displayName(ref.name) + ': ' + e.message);
    }
  }
  if (!dir && !opened.length) {
    if (errors.length) toast(errors[0], 'error', 6200);
    return;
  }
  if (dir || (!sample && isExample(root))) {
    const oldExample = isExample(root);
    root = dir || null;
    expanded.clear();
    if (root) {
      expanded.add(root.key);
      if (sample) for (const child of root.children) if (child.name === 'src') expanded.add(child.key);
    }
    if (oldExample || sample)
      removeDocs(tabs.filter(d => isExample(d.ref) && !d.dirty && !d.saving && !opened.includes(d)));
    if (root && !sample) {
      for (const d of [...tabs])
        if (d.ref.source === root.source && !io.belongs(d.ref, root)) {
          try {
            d.ref = (await io.attachToRoot(d.ref, root)) || d.ref;
          } catch {}
        }
    }
    if (dir) showSide(true, 'files');
  }
  if (opened.length) activate(opened[0], working, { focus: !sample || !narrow() });
  else refresh();
  if (sample && narrow()) showSide(false);
  if (errors.length || warning || files.length > 32) {
    toast(
      errors[0] || warning || 'Tek seferde en fazla 32 dosya açabilirsiniz.',
      errors.length ? 'error' : 'info',
      6000
    );
  }
}
function openExample() {
  if (isExample(root)) {
    const src = root.children.find(x => x.name === 'src');
    const file = src.children.find(x => x.name === 'main.js');
    showSide(!narrow(), 'files');
    return openRef(file);
  }
  return loadSelection(io.example(), true);
}
function closeFolder() {
  const old = root;
  root = null;
  expanded.clear();
  if (isExample(old)) removeDocs(tabs.filter(d => io.belongs(d.ref, old) && !d.dirty && !d.saving));
  refresh();
}
function suggestedName(doc) {
  if (doc.ref.source !== 'untitled') return doc.ref.name;
  const id = languageOf(doc);
  const ext =
    {
      plaintext: '.txt',
      javascript: '.js',
      typescript: '.ts',
      python: '.py',
      html: '.html',
      markdown: '.md',
      css: '.css',
      json: '.json',
      csharp: '.cs',
      yaml: '.yaml',
    }[id] ||
    languages.find(l => l.id === id)?.extensions?.[0] ||
    '.txt';
  return doc.ref.name + ext;
}
async function save(doc = current(), as = false, quiet = false) {
  if (!doc?.model || doc.saving) return false;
  if (!doc.dirty && !as && ['native', 'disk'].includes(doc.ref.source)) {
    if (!quiet) toast('Dosya zaten kaydedildi.', 'ok', 1800);
    focusEditor();
    return true;
  }
  const text = doc.model.getValue(),
    id = doc.model.getAlternativeVersionId(),
    encoding = doc.encoding;
  doc.saving = true;
  updateActions();
  try {
    const result = await io.write({
      ref: doc.ref,
      name: suggestedName(doc),
      text,
      encoding,
      stamp: doc.stamp,
      as,
      folder: doc.suggestDir || doc.ref.parent || root,
      others: tabs.filter(t => t !== doc).map(t => t.ref),
    });
    if (!result) return false;
    let ref = result.ref;
    if (io.belongs(doc.ref, root) && (await io.sameRef(doc.ref, ref))) ref = doc.ref;
    else if (root)
      try {
        ref = (await io.attachToRoot(ref, root)) || ref;
      } catch {}
    doc.ref = ref;
    doc.suggestDir = null;
    doc.stamp = result.stamp;
    doc.baseId = id;
    doc.baseEncoding = encoding;
    doc.base = text;
    if (doc.media && !svg(ref)) swapPreview(doc, null);
    const newLang = detectLanguage(ref.name, text);
    if (!doc.languagePicked && newLang !== doc.autoLanguage) {
      E.setModelLanguage(doc.model, newLang);
      doc.autoLanguage = newLang;
      doc.symbols = null;
    }
    if (compare?.doc === doc) exitDiff(false);
    doc.dirty = isDirty(doc);
    for (const p of io.ancestors(ref).slice(0, -1)) expanded.add(p.key);
    if (!quiet) toast(nameOf(doc) + (result.downloaded ? ' indirildi.' : ' kaydedildi.'), 'ok', 2300);
    return !doc.dirty;
  } catch (e) {
    reportError(e);
    return false;
  } finally {
    doc.saving = false;
    refresh();
    if (doc === current() && !$('#query:focus,.find-widget:focus-within,.console-mount:focus-within'))
      focusEditor();
  }
}
async function reloadFile() {
  const doc = current();
  if (!doc || doc.saving) return;
  if (!doc.model) {
    const media = await readMedia(doc.ref);
    if (!tabs.includes(doc)) {
      releaseMedia(media);
      return;
    }
    swapPreview(doc, media);
    return;
  }
  const previewOpen = !!doc.media;
  if (doc.dirty) {
    const answer = await ask(
      'Dosya yeniden yüklensin mi?',
      `“${nameOf(doc)}” için kaydedilmemiş değişiklikler silinecek.`,
      [
        ['İptal', false, 'primary'],
        ['Yeniden yükle', true, 'danger'],
      ],
      'refresh-cw'
    );
    if (!answer) return;
  }
  const id = doc.model.getVersionId(),
    ref = doc.ref,
    encoding = doc.encoding;
  const loaded = await io.read(ref);
  if (!tabs.includes(doc)) return;
  if (id !== doc.model.getVersionId() || doc.ref !== ref || doc.saving || doc.encoding !== encoding) {
    toast('Bu sırada dosya düzenlendi. Yeniden yükleme iptal edildi.', 'info');
    return;
  }
  if (compare?.doc === doc) exitDiff(false);
  if (doc.media) swapPreview(doc, null);
  doc.stamp = loaded.stamp;
  if (doc.model.getValue() !== loaded.text) {
    const savedViews = panes.filter(p => p.doc === doc).map(p => [p, p.ed.getPosition()]);
    doc.model.setValue(loaded.text);
    doc.marks = [];
    doc.views = [];
    doc.model.detectIndentation(config.spaces, config.tab);
    for (const [p, pos] of savedViews)
      if (pos) {
        const at = doc.model.validatePosition(pos);
        p.ed.setPosition(at);
        p.ed.revealPositionInCenterIfOutsideViewport(at);
      }
  }
  doc.base = doc.model.getValue();
  doc.baseId = doc.model.getAlternativeVersionId();
  doc.encoding = doc.baseEncoding = loaded.encoding;
  doc.dirty = false;
  doc.symbols = null;
  if (previewOpen && svg(ref)) swapPreview(doc, svgImage(doc.model.getValue()));
  refresh();
  focusEditor();
  toast(nameOf(doc) + ' yeniden yüklendi.');
}
async function saveAll() {
  const list = tabs.filter(t => t.dirty);
  for (const doc of list) if (!(await save(doc, false, true))) return false;
  toast(list.length ? `${list.length} dosya kaydedildi.` : 'Kaydedilmemiş değişiklik yok.');
  return true;
}
async function canClose(docs) {
  for (const d of docs) {
    if (d.saving) {
      toast('Kaydetme işleminin tamamlanmasını bekleyin.', 'info');
      return false;
    }
    if (!d.dirty) continue;
    const result = await ask(
      'Değişiklikler kaydedilsin mi?',
      `“${nameOf(d)}” dosyasında kaydedilmemiş değişiklikler var. Kaydetmeden kapatırsanız bu değişiklikler kaybolacak.`,
      [
        ['Kaydetme', 'discard', 'danger'],
        ['İptal', 'cancel'],
        ['Kaydet', 'save', 'primary'],
      ],
      'file-pen-line'
    );
    if (result === 'save') {
      if (!(await save(d))) return false;
    } else if (result !== 'discard') return false;
  }
  return true;
}
function removeDocs(docs) {
  if (!docs.length) return;
  const remove = new Set(docs);
  exitDiff(false);
  const idx = tabs.findIndex(d => remove.has(d));
  for (let i = tabs.length - 1; i >= 0; i--) if (remove.has(tabs[i])) tabs.splice(i, 1);
  if (split && !tabs.length) toggleSplit(false);
  for (const pane of panes)
    if (remove.has(pane.doc)) assignDoc(pane, tabs[Math.min(idx, tabs.length - 1)] || null);
  nav = nav.filter(d => !remove.has(d));
  navIndex = nav.lastIndexOf(current());
  if (navIndex < 0) {
    navIndex = nav.length - 1;
    historyAdd(current());
  }
  for (const doc of remove) {
    doc.model?.dispose();
    releaseMedia(doc.media);
  }
}
async function closeDocs(list) {
  if (closing || modalOpen()) return;
  closing = true;
  try {
    const docs = list.filter(d => tabs.includes(d));
    if (!(await canClose(docs))) return;
    removeDocs(docs);
    refresh();
    if (current()) focusEditor();
  } finally {
    closing = false;
  }
}
async function requestClose() {
  if (closing || modalOpen()) return;
  closing = true;
  try {
    if ((await canClose([...tabs])) && (await development.confirmExit())) io.quit();
  } finally {
    closing = false;
  }
}

// Sekmeler ve gezinti izi
function tabMenu(d) {
  return [
    { name: 'Kaydet', ico: 'save', disabled: !d.model, run: () => save(d) },
    { name: 'Farklı kaydet…', ico: 'file-down', disabled: !d.model, run: () => save(d, true) },
    { name: 'Yolu kopyala', ico: 'copy', run: () => copyPath(d.ref) },
    { name: 'Yanda aç', ico: 'columns-2', run: () => openBeside(d), disabled: innerWidth < 650 },
    { name: 'Değişiklikleri karşılaştır', ico: 'git-compare', run: () => openDiff(d), disabled: !d.dirty },
    null,
    { name: 'Kapat', ico: 'x', run: () => closeDocs([d]) },
    {
      name: 'Diğerlerini kapat',
      ico: 'file-stack',
      run: () => closeDocs(tabs.filter(t => t !== d)),
      disabled: tabs.length < 2,
    },
    actionItem('closeAll'),
  ];
}
async function copyPath(ref) {
  try {
    await io.copied(io.pathOf(ref));
    toast('Dosya yolu kopyalandı.', 'ok', 1600);
  } catch {
    toast('Panoya erişim izni verilmedi.', 'error');
  }
}
function renderTabs(scroll = true) {
  const strip = $('#tabs'),
    left = strip.scrollLeft;
  strip.replaceChildren();
  for (const doc of tabs) {
    const active = doc === current(),
      other = split && !active && panes.some(p => p.doc === doc);
    const label = el('span', 'tab-name ell', nameOf(doc));
    if (tabs.some(d => d !== doc && d.ref.name === doc.ref.name) && doc.ref.parent)
      label.append(el('small', '', displayName(doc.ref.parent.name)));
    const close = btn(
      'tab-close',
      'Sekmeyi kapat: ' + nameOf(doc),
      attempt(e => {
        e.stopPropagation();
        return closeDocs([doc]);
      }),
      icon('x', 14)
    );
    const tab = el(
      'div',
      'tab row' + (active ? ' active' : '') + (doc.dirty ? ' dirty' : '') + (other ? ' secondary' : ''),
      iconOf(doc),
      label,
      close
    );
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', active);
    tab.tabIndex = active ? 0 : -1;
    tab.title = io.pathOf(doc.ref) + (doc.dirty ? ' • Kaydedilmedi' : '');
    tab.onclick = () => activate(doc);
    tab.onkeydown = e => {
      if (e.target === tab) {
        if (['Enter', ' '].includes(e.key)) {
          e.preventDefault();
          activate(doc);
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          cycleTabs(e.key === 'ArrowLeft' ? -1 : 1);
          $('.tab.active')?.focus();
        }
      }
    };
    tab.onauxclick = attempt(e => {
      if (e.button === 1) return closeDocs([doc]);
    });
    tab.onmousedown = e => {
      if (e.button === 1) e.preventDefault();
    };
    tab.oncontextmenu = e => {
      e.preventDefault();
      menu(tab, tabMenu(doc), e);
    };
    tab.draggable = true;
    tab.ondragstart = e => {
      dragged = doc;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-dize-tab', doc.ref.key);
    };
    tab.ondragover = e => {
      if (dragged && dragged !== doc) {
        e.preventDefault();
        tab.classList.add('drag-to');
      }
    };
    tab.ondragleave = () => tab.classList.remove('drag-to');
    tab.ondragend = () => {
      dragged = null;
      tab.classList.remove('drag-to');
    };
    tab.ondrop = e => {
      if (!dragged || dragged === doc) return;
      e.preventDefault();
      const at = tabs.indexOf(doc);
      tabs.splice(tabs.indexOf(dragged), 1);
      tabs.splice(at, 0, dragged);
      const moved = dragged;
      dragged = null;
      activate(moved);
    };
    strip.append(tab);
  }
  strip.scrollLeft = left;
  if (scroll) $('#tabs .active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
function cycleTabs(step) {
  if (tabs.length) activate(tabs[(tabs.indexOf(current()) + step + tabs.length) % tabs.length]);
}
function getSymbols(d) {
  return d?.model && !d.media ? (d.symbols ||= symbolsFor(d.model)) : [];
}
function currentSymbol(p) {
  if (!p.doc) return null;
  const line = p.ed.getPosition()?.lineNumber;
  return getSymbols(p.doc).findLast(x => x.line <= line);
}
function updateCrumbSymbol(p) {
  if (!p?.doc || p.doc.media || !p.crumb || !p.doc.symbols) return;
  const sym = currentSymbol(p);
  if (p.lastSymbol === sym) return;
  p.lastSymbol = sym;
  if (sym) {
    p.crumb.hidden = false;
    p.crumb.replaceChildren(
      icon('chevron-right', 13, 'crumb-sep'),
      symbolIcon(sym),
      el('span', 'ell', sym.name)
    );
  } else p.crumb.hidden = true;
}
function renderTrails() {
  for (const p of panes) {
    const d = p.doc,
      f = p.trail;
    f.replaceChildren();
    p.host.classList.toggle('active', working === p);
    if (!d) continue;
    const chain = io.ancestors(d.ref);
    for (const ref of chain) {
      const isFile = ref.kind === 'file',
        isRoot = ref === chain[0] && !isFile;
      if (f.childNodes.length) f.append(icon('chevron-right', 13, 'crumb-sep'));
      const b = btn(
        'crumb-part row' + (isFile ? ' filename' : ''),
        io.pathOf(ref),
        attempt(async () => {
          if (working !== p) {
            working = p;
            historyAdd(d);
            refresh();
          }
          if (isFile) return quickOpen();
          if (io.belongs(ref, root)) {
            for (const n of io.ancestors(ref)) expanded.add(n.key);
            await io.childrenOf(ref);
            showSide(true, 'files');
            all('.tree-item')
              .find(n => n.dataset.ref === ref.key)
              ?.scrollIntoView({ block: 'nearest' });
          } else return quickOpen();
        }),
        isFile ? iconOf(d) : isRoot ? icon('folder', 14) : null,
        el('span', 'ell', displayName(ref.name))
      );
      f.append(b);
    }
    getSymbols(d);
    p.crumb = btn(
      'crumb-part row symbol-link',
      'Simgelere git',
      attempt(() => {
        working = p;
        return outlinePicker();
      })
    );
    p.lastSymbol = undefined;
    if (!d.media) {
      f.append(p.crumb);
      updateCrumbSymbol(p);
    }
    if (svg(d.ref) && d.model) {
      const b = btn(
        'svg-action row',
        d.media ? 'SVG kodunu düzenle' : 'Görsel olarak önizle',
        () => {
          working = p;
          toggleSvg(d);
        },
        icon(d.media ? 'code-xml' : 'image', 14),
        d.media ? 'Kod' : 'Önizle'
      );
      f.append(el('span', 'grow'), b);
    }
    if (split)
      f.append(
        el('span', 'grow'),
        btn(
          'btn split-close',
          'Bu bölmeyi kapat',
          () => toggleSplit(false, panes[1 - p.index]),
          icon('x', 15)
        )
      );
  }
}

// Gezgin
async function toggleDirectory(dir, force) {
  const open = force ?? !expanded.has(dir.key);
  if (open) {
    expanded.add(dir.key);
    try {
      await io.childrenOf(dir);
    } catch (e) {
      expanded.delete(dir.key);
      throw e;
    }
  } else expanded.delete(dir.key);
  renderTree();
}
function fileContext(e, ref, doc, anchor) {
  e.preventDefault();
  let items;
  if (ref.kind === 'dir')
    items = [
      { name: 'Yeni dosya', ico: 'file-plus-2', run: () => newFile(ref) },
      ...(io.desktop && ref.source === 'native'
        ? [
            { name: 'CMD ile aç', ico: 'square-terminal', run: () => development.newTerminal('cmd', ref) },
            {
              name: 'PowerShell ile aç',
              ico: 'terminal',
              run: () => development.newTerminal('powershell', ref),
            },
            { name: 'Sunucu başlat…', ico: 'server', run: () => development.newServer(ref) },
            null,
          ]
        : []),
      {
        name: expanded.has(ref.key) ? 'Daralt' : 'Genişlet',
        ico: 'folder',
        run: () => toggleDirectory(ref),
      },
      actionItem('refresh'),
      null,
      actionItem('folder'),
      actionItem('closeFolder'),
    ];
  else
    items = [
      { name: 'Aç', ico: 'file', run: () => (doc ? activate(doc) : openRef(ref)) },
      {
        name: 'Yanda aç',
        ico: 'columns-2',
        disabled: innerWidth < 650,
        run: () => (doc ? openBeside(doc) : openRef(ref, true)),
      },
      { name: 'Yolu kopyala', ico: 'copy', run: () => copyPath(ref) },
      ...(doc
        ? [
            null,
            { name: 'Farklı kaydet…', ico: 'save', disabled: !doc.model, run: () => save(doc, true) },
            { name: 'Sekmeyi kapat', ico: 'x', run: () => closeDocs([doc]) },
          ]
        : []),
    ];
  menu(anchor, items, e);
}
function renderTree() {
  const tree = $('#tree');
  const y = tree.scrollTop,
    x = tree.scrollLeft;
  const selected = document.activeElement?.closest('#tree .tree-item')?.dataset.ref;
  const keyed = new Map(tabs.map(d => [d.ref.key, d]));
  let total = 0;
  const body = el('div', 'tree-body');
  function node(ref, level, container) {
    if (++total > 6500) return;
    const dir = ref.kind === 'dir',
      opened = dir && expanded.has(ref.key),
      isRoot = ref === root;
    const doc = keyed.get(ref.key),
      active = doc && doc === current();
    const caret = dir ? icon(opened ? 'chevron-down' : 'chevron-right', 14, 'fold') : null;
    const folderColor =
      ref.name === 'src'
        ? 'violet'
        : ref.name === 'assets'
          ? 'orange'
          : ref.name === 'utils'
            ? 'cyan'
            : 'blue';
    const image = dir
      ? icon(opened ? 'folder-open' : 'folder', 16, 'foldericon ' + (isRoot ? 'rooticon' : folderColor))
      : doc
        ? iconOf(doc)
        : fileIcon(ref.name);
    const title = el('span', 'ell tree-name', displayName(ref.name));
    const b = btn(
      'tree-item row' + (active ? ' active' : '') + (isRoot ? ' root-row' : '') + (dir ? ' directory' : ''),
      io.pathOf(ref),
      attempt(() => (dir ? toggleDirectory(ref) : doc ? activate(doc) : openRef(ref))),
      caret,
      image,
      title,
      doc?.dirty
        ? el('span', 'dirty-dot')
        : isRoot && isExample(ref)
          ? el('span', 'sample-tag', 'Örnek')
          : null
    );
    b.style.setProperty('--level', level);
    b.dataset.ref = ref.key;
    if (dir) b.setAttribute('aria-expanded', opened);
    else if (active) b.setAttribute('aria-current', 'true');
    b.oncontextmenu = e => fileContext(e, ref, doc, b);
    b.onkeydown = e => {
      let focus;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const nodes = all('button.tree-item', tree);
        focus = nodes[nodes.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1)];
      } else if (e.key === 'ArrowLeft') {
        if (opened) b.click();
        else focus = all('.tree-item', tree).find(item => item.dataset.ref === ref.parent?.key);
      } else if (e.key === 'ArrowRight' && dir) {
        if (!opened) b.click();
        else focus = b.nextElementSibling?.querySelector('button');
      } else return;
      e.preventDefault();
      focus?.focus();
    };
    container.append(b);
    if (opened) {
      const section = el('div', 'tree-branch');
      section.style.setProperty('--depth', level);
      for (const child of ref.children || []) node(child, level + 1, section);
      if (!ref.children?.length)
        section.append(el('span', 'tree-message', ref.children ? 'Klasör boş' : 'Yükleniyor…'));
      if (ref.limited) section.append(el('span', 'tree-message', 'İlk 5.000 öğe gösteriliyor.'));
      container.append(section);
    }
  }
  if (root) node(root, 0, body);
  const external = tabs.filter(d => !io.belongs(d.ref, root));
  if (external.length) {
    body.append(el('div', 'tree-label', root ? 'Diğer açık dosyalar' : 'Açık dosyalar'));
    for (const d of external) node(d.ref, 0, body);
  }
  if (total > 6500) body.append(el('p', 'empty-text', 'Çok fazla öğe açık. Birkaç klasörü daraltın.'));
  if (!root) {
    if (!external.length)
      body.append(
        empty('folder-open', 'Klasör açık değil', 'Bir klasör seçerek dosyalarını burada gezebilirsiniz.')
      );
    body.append(
      btn('open-folder row', 'Klasör aç', () => run('folder'), icon('folder-open', 15), 'Klasör aç')
    );
  }
  tree.replaceChildren(body);
  tree.scrollTop = y;
  tree.scrollLeft = x;
  if (selected)
    all('button.tree-item', tree)
      .find(t => t.dataset.ref === selected)
      ?.focus({ preventScroll: true });
}
async function refreshFolder() {
  if (!root) return;
  async function update(dir) {
    const children = await io.childrenOf(dir, true);
    for (const child of children) if (child.kind === 'dir' && expanded.has(child.key)) await update(child);
  }
  await update(root);
  refresh();
  toast('Klasör listesi yenilendi.', 'ok', 1900);
}
function renderOutline() {
  const d = current(),
    elements = getSymbols(d),
    list = $('#symbols');
  $('#outline').hidden = !d || !!d.media;
  $('#outline').classList.toggle('collapsed', !config.outline);
  $('#outlineToggle').setAttribute('aria-expanded', config.outline);
  if (!d || !config.outline) return;
  const y = list.scrollTop;
  list.replaceChildren();
  if (!elements.length) {
    list.append(el('div', 'no-symbol', 'Bu belgede simge bulunamadı.'));
    return;
  }
  for (const item of elements)
    list.append(
      btn(
        'symbol-row row',
        `${item.name} · ${item.line}. satır`,
        () => jump(d, item.line, item.col),
        symbolIcon(item),
        el('span', 'ell', item.name),
        el('span', 'grow'),
        el('span', 'symbol-line', String(item.line))
      )
    );
  list.scrollTop = y;
}
function showSide(enabled, name = panel) {
  if (focusMode && enabled) setFocusMode(false);
  if (panel === 'search' && (!enabled || name !== 'search')) search?.stop();
  sidebar = enabled;
  panel = name;
  $('#side').hidden = !enabled;
  $('#shade').classList.toggle('visible', enabled);
  for (const el of all('.sideview')) el.hidden = el.id !== panel + 'Panel';
  renderSide();
  updateActions();
  sizeColumns();
}
function toolPanel(name, force = false) {
  showSide(force || !sidebar || panel !== name, name);
  if (sidebar && name === 'search') {
    const d = current(),
      s = editor().getSelection();
    search.focus(d?.model && !d.media && s && !s.isEmpty() ? d.model.getValueInRange(s) : '');
  } else if (!sidebar) focusEditor();
}
function renderSide() {
  if (!sidebar) return;
  if (panel === 'files') {
    renderTree();
    renderOutline();
  }
  if (panel === 'changes') renderChanges();
  if (panel === 'bookmarks') renderBookmarks();
}

// Yer imleri konumlarını metin düzenlendiğinde de izleyen model süslemeleridir.
function marks(doc) {
  const items = [];
  for (const id of doc.marks) {
    const range = doc.model.getDecorationRange(id);
    if (range) items.push({ doc, id, line: range.startLineNumber });
  }
  return items.sort((a, b) => a.line - b.line);
}
function toggleMark(doc = current(), line = editor()?.getPosition()?.lineNumber) {
  if (!doc || !line) return;
  const existing = marks(doc).find(x => x.line === line);
  if (existing) {
    doc.model.deltaDecorations([existing.id], []);
    doc.marks.splice(doc.marks.indexOf(existing.id), 1);
  } else {
    const ids = doc.model.deltaDecorations(
      [],
      [
        {
          range: new monaco.Range(line, 1, line, 1),
          options: {
            stickiness: E.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            linesDecorationsClassName: 'dize-bookmark',
            linesDecorationsTooltip: 'Yer imi',
            overviewRuler: { color: '#8cd24e', position: E.OverviewRulerLane.Left },
          },
        },
      ]
    );
    doc.marks.push(...ids);
  }
  if (panel === 'bookmarks') renderBookmarks();
  updateActions();
  toast(existing ? 'Yer imi kaldırıldı.' : `${line}. satıra yer imi eklendi.`, 'ok', 1600);
}
function clearMarks() {
  for (const d of tabs) {
    d.model?.deltaDecorations(d.marks, []);
    d.marks = [];
  }
  renderBookmarks();
  updateActions();
}
function nextMark() {
  const all = tabs.flatMap(marks);
  if (!all.length) {
    toast('Önce Ctrl+F2 ile bir yer imi ekleyin.', 'info');
    return;
  }
  const i = tabs.indexOf(current()),
    line = editor().getPosition()?.lineNumber;
  const mark = all.find(m => tabs.indexOf(m.doc) > i || (m.doc === current() && m.line > line)) || all[0];
  jump(mark.doc, mark.line);
}
function renderBookmarks() {
  const wrap = $('#bookmarkList');
  wrap.replaceChildren();
  for (const doc of tabs) {
    const items = marks(doc);
    if (!items.length) continue;
    wrap.append(
      el(
        'div',
        'list-heading row',
        iconOf(doc),
        el('span', 'ell', nameOf(doc)),
        el('span', 'grow'),
        el('span', 'count', String(items.length))
      )
    );
    for (const { line } of items) {
      const title = doc.model.getLineContent(line).trim().slice(0, 110) || 'Boş satır';
      const go = btn(
        'row bookmark-line grow',
        `${line}. satıra git`,
        () => jump(doc, line),
        el('span', 'hit-num', String(line)),
        el('span', 'ell', title)
      );
      wrap.append(
        el(
          'div',
          'list-entry row',
          go,
          btn('btn remove-mark', 'Yer imini kaldır', () => toggleMark(doc, line), icon('x', 14))
        )
      );
    }
  }
  if (!wrap.childNodes.length)
    wrap.append(
      empty('bookmark', 'Yer imi yok', 'Bir satıra yer imi eklemek için Ctrl+F2 tuşlarına basın.')
    );
}
function openDiff(doc = current()) {
  if (!doc?.dirty) return;
  if (doc.media) swapPreview(doc, null);
  activate(doc);
  for (const v of all('#panes video')) v.pause();
  $('#panes').hidden = true;
  $('#comparison').hidden = false;
  $('#diffTitle').textContent =
    `${nameOf(doc)} · ${doc.ref.source === 'untitled' ? 'İlk hâli' : 'Son kayıt'} ↔ Düzenlenen`;
  const original = E.createModel(doc.base, languageOf(doc));
  const view = E.createDiffEditor($('#diffBox'), {
    ...options(600),
    readOnly: true,
    domReadOnly: true,
    originalEditable: false,
    renderSideBySide: true,
    enableSplitViewResizing: true,
    useInlineViewWhenSpaceIsLimited: true,
    renderSideBySideInlineBreakpoint: 720,
    minimap: { enabled: false },
    diffWordWrap: config.wrap ? 'on' : 'off',
    ignoreTrimWhitespace: false,
    renderOverviewRuler: true,
    renderIndicators: true,
    renderMarginRevertIcon: false,
    originalAriaLabel: 'Son kaydedilen metin',
    modifiedAriaLabel: 'Güncel metin',
  });
  compare = { doc, view, original };
  view.setModel({ original, modified: doc.model });
  view.getModifiedEditor().onDidChangeCursorPosition(queueStatus);
  view.getModifiedEditor().focus();
  refresh();
}
function exitDiff(redraw = true) {
  if (!compare) return;
  const old = compare;
  compare = null;
  old.view.setModel(null);
  old.view.dispose();
  old.original.dispose();
  $('#comparison').hidden = true;
  $('#panes').hidden = false;
  if (redraw) {
    refresh();
    focusEditor();
  }
}
function renderChanges() {
  const wrap = $('#changeList');
  wrap.replaceChildren();
  const dirty = tabs.filter(t => t.dirty);
  if (!dirty.length) {
    wrap.append(
      empty(
        'circle-check',
        'Değişiklik yok',
        'Düzenlediğiniz dosyaları son kayıtlarıyla burada karşılaştırabilirsiniz.'
      )
    );
    return;
  }
  wrap.append(el('div', 'tree-label', `Kaydedilmemiş · ${dirty.length}`));
  for (const d of dirty) {
    const entry = btn(
      'row change-line grow',
      'Değişiklikleri karşılaştır',
      () => openDiff(d),
      iconOf(d),
      el('span', 'ell', nameOf(d)),
      el('span', 'grow'),
      el('span', 'change-state', d.ref.source === 'untitled' ? 'Y' : 'D')
    );
    wrap.append(
      el(
        'div',
        'list-entry row' + (d === compare?.doc ? ' selected' : ''),
        entry,
        btn(
          'btn',
          'Kaydet',
          attempt(() => save(d)),
          icon('save', 15)
        )
      )
    );
  }
  wrap.append(el('p', 'small', 'Son kaydedilen metinle karşılaştırmak için dosyaya tıklayın.'));
}
function renderIssues() {
  const issues = [];
  let errors = 0,
    warnings = 0;
  for (const doc of tabs) {
    if (!doc.model) continue;
    const entries = E.getModelMarkers({ resource: doc.model.uri });
    for (const problem of entries) {
      const bad = problem.severity === monaco.MarkerSeverity.Error;
      if (!bad && problem.severity !== monaco.MarkerSeverity.Warning) continue;
      if (bad) errors++;
      else warnings++;
      issues.push({ doc, problem, bad });
    }
  }
  const report = $('#report');
  report.replaceChildren(
    icon('circle-x', 14, errors ? 'coral' : ''),
    String(errors),
    icon('triangle-alert', 14, warnings ? 'gold' : ''),
    String(warnings)
  );
  report.title = `Sorunlar · ${errors} hata, ${warnings} uyarı (Ctrl+Shift+M)`;
  if (bottom !== 'issues') return;
  const list = $('#issues');
  list.replaceChildren();
  $('#problemCount').textContent = String(issues.length);
  if (!issues.length)
    list.append(
      el(
        'div',
        'no-issues row',
        icon('circle-check', 17, 'mint'),
        'Açık dosyalarda bildirilen bir sorun yok.'
      )
    );
  for (const { doc, problem: p, bad } of issues.slice(0, 300)) {
    list.append(
      btn(
        'issue row',
        p.message,
        () =>
          jump(
            doc,
            p.startLineNumber,
            p.startColumn,
            p.endLineNumber === p.startLineNumber ? p.endColumn - p.startColumn : 0
          ),
        icon(bad ? 'circle-x' : 'triangle-alert', 15, bad ? 'coral' : 'gold'),
        el('span', 'ell', p.message),
        el('span', 'grow'),
        el('span', 'issue-where', `${nameOf(doc)} · ${p.startLineNumber}:${p.startColumn}`)
      )
    );
  }
}
function showBottom(name, defaultSession = false) {
  if (name && focusMode) setFocusMode(false);
  if (name) autoHideSide();
  bottom = name || false;
  $('#diagnostics').hidden = !name;
  development.switchPanel(bottom, defaultSession);
  renderIssues();
  updateActions();
  if (!name) focusEditor();
}
function showProblems() {
  development.toggle('issues');
}
function renderStatus() {
  statusTask = 0;
  const d = current();
  $('#status').classList.toggle('inactive', !d);
  $('#status').classList.toggle('previewing', !!d?.media);
  $('#mediaInfo').hidden = !d?.media;
  if (d?.media) {
    $('#mediaInfo').replaceChildren(...mediaStatus(d));
    return;
  }
  if (!d) return;
  const ed = compare?.view.getModifiedEditor() || editor();
  const p = ed.getPosition();
  if (!p) return;
  const sel = ed.getSelections() || [];
  let info = '';
  if (sel.length > 1) info = ` (${sel.length} imleç)`;
  else if (sel[0] && !sel[0].isEmpty()) info = ` (${d.model.getValueLengthInRange(sel[0])} seçili)`;
  $('#pos').textContent = `Sat ${p.lineNumber}, Süt ${p.column}` + info;
  const opts = d.model.getOptions();
  $('#indent').textContent = (opts.insertSpaces ? 'Boşluk: ' : 'Sekme: ') + opts.tabSize;
  $('#encoding').textContent = d.encoding;
  $('#eol').textContent = d.model.getEOL() === '\n' ? 'LF' : 'CRLF';
  const label = languageLabel(languageOf(d));
  if ($('#language').textContent !== label) $('#language').replaceChildren(icon('braces', 14), label);
}
function queueStatus() {
  if (!statusTask) statusTask = requestAnimationFrame(renderStatus);
}
function refresh() {
  $('#editArea').classList.toggle('empty-state', !current());
  $('#welcome').hidden = !!current();
  renderTabs();
  renderSide();
  renderTrails();
  renderIssues();
  renderStatus();
  updateActions();
  recordState();
  $('#folderBadge').replaceChildren(
    icon('folder-open', 14),
    el('span', 'ell', root ? displayName(root.name) : 'Klasör aç')
  );
  $('#folderBadge').title = (root ? io.pathOf(root) + ' · ' : '') + 'Klasör aç (Ctrl+K, O)';
}

// Yerleşim ve tercihler
function sizeColumns() {
  const max = Math.max(170, Math.min(580, innerWidth - (narrow() ? 90 : 458)));
  document.documentElement.style.setProperty(
    '--side-w',
    clamp(config.width, Math.min(max, 200), max) + 'px'
  );
  document.documentElement.style.setProperty(
    '--panel-h',
    clamp(config.bottom, 90, Math.max(90, innerHeight - 290)) + 'px'
  );
  document.documentElement.style.setProperty('--share', splitPos * 100 + '%');
}
function setFocusMode(on = !focusMode) {
  focusMode = on;
  $('#app').classList.toggle('zen', on);
  updateActions();
  sizeColumns();
  focusEditor();
  const b = $('[data-action="focus"]');
  b.replaceChildren(icon(on ? 'minimize-2' : 'maximize-2', 16));
  b.title = on ? 'Odak modundan çık (Esc)' : 'Odak modu (F11)';
}
function installSashes() {
  function install(id, change, reset) {
    const s = $(id);
    s.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      s.setPointerCapture(e.pointerId);
      s.classList.add('dragging');
      s.onpointermove = p => {
        change(p);
        sizeColumns();
      };
      s.onlostpointercapture = () => {
        s.onpointermove = null;
        s.classList.remove('dragging');
        persist();
      };
    };
    s.ondblclick = () => {
      reset();
      sizeColumns();
      persist();
    };
  }
  install(
    '#resizeSide',
    e => {
      config.width = Math.round(clamp(e.clientX - $('#side').getBoundingClientRect().left, 188, 580));
    },
    () => (config.width = 246)
  );
  install(
    '#resizeBottom',
    e => {
      config.bottom = Math.round(
        clamp($('#workspace').getBoundingClientRect().bottom - e.clientY, 96, 650)
      );
    },
    () => (config.bottom = 224)
  );
  install(
    '#resizeSplit',
    e => {
      const r = $('#panes').getBoundingClientRect();
      splitPos = clamp((e.clientX - r.left) / r.width, 0.22, 0.78);
    },
    () => (splitPos = 0.5)
  );
  let wasNarrow = narrow();
  window.addEventListener('resize', () => {
    if (wasNarrow !== narrow()) {
      wasNarrow = narrow();
      if (narrow()) showSide(false);
    }
    if (innerWidth < 650 && split) toggleSplit(false);
    sizeColumns();
  });
}
function applyConfig(indent = false) {
  document.documentElement.dataset.theme = config.theme;
  io.setTheme(config.theme);
  development?.appearance();
  E.setTheme('dize-' + config.theme);
  for (const p of panes) p.ed.updateOptions(options(p.host.clientWidth));
  if (compare)
    compare.view.updateOptions({
      ...options(600),
      readOnly: true,
      domReadOnly: true,
      minimap: { enabled: false },
      diffWordWrap: config.wrap ? 'on' : 'off',
    });
  if (indent && current()?.model)
    current().model.updateOptions({ tabSize: config.tab, insertSpaces: config.spaces });
  const toggle = $('[data-action="theme"]');
  toggle.replaceChildren(icon(config.theme === 'dark' ? 'sun' : 'moon', 22));
  toggle.title = config.theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç';
  toggle.setAttribute('aria-label', toggle.title);
  sizeColumns();
  persist();
  if (ready) refresh();
}
function adjustFont(by) {
  if (working?.mediaView) {
    working.mediaView.adjust(by);
    return;
  }
  config.font = by === 0 ? 15 : clamp(config.font + by, 10, 32);
  applyConfig();
}
async function chooseIndent() {
  const d = current(),
    m = d.model,
    { tabSize, insertSpaces } = m.getOptions();
  const items = [];
  for (const s of [true, false])
    for (const n of [1, 2, 3, 4, 6, 8])
      items.push({
        name: s ? `${n} boşluk` : `Sekme · ${n} sütun`,
        ico: s ? 'indent-increase' : 'arrow-right',
        active: tabSize === n && insertSpaces === s,
        run: () => m.updateOptions({ tabSize: n, insertSpaces: s }),
      });
  const item = await picker('Girinti boyutu', items, { icon: 'indent-increase', hint: 'Bu dosya için' });
  item?.run();
  queueStatus();
  focusEditor();
}
async function chooseEncoding() {
  const d = current();
  const entry = await picker(
    'Kaydetme kodlamasını seçin',
    io.encodings.map(name => ({ name, active: d.encoding === name, ico: 'file-type-2' })),
    { icon: 'type', hint: 'Bir sonraki kayıtta uygulanır' }
  );
  if (entry) {
    d.encoding = entry.name;
    setDirty(d);
    queueStatus();
  }
  focusEditor();
}
async function chooseEol() {
  const m = current().model;
  const entry = await picker('Satır sonu düzeni', [
    {
      name: 'LF',
      detail: 'Unix / macOS',
      ico: 'corner-down-left',
      active: m.getEOL() === '\n',
      sequence: E.EndOfLineSequence.LF,
    },
    {
      name: 'CRLF',
      detail: 'Windows',
      ico: 'corner-down-left',
      active: m.getEOL() !== '\n',
      sequence: E.EndOfLineSequence.CRLF,
    },
  ]);
  if (entry && !entry.active) {
    m.pushStackElement();
    m.pushEOL(entry.sequence);
    m.pushStackElement();
    setDirty(current());
    queueStatus();
  }
  focusEditor();
}
async function chooseLanguage() {
  const d = current();
  const id = languageOf(d);
  const items = languages.map(x => ({
    id: x.id,
    name: x.label,
    active: x.id === id,
    search: [x.label, x.id, ...(x.aliases || []), ...(x.extensions || [])].join(' '),
    art: () => fileIcon(x.extensions?.[0] || 'metin.txt', x.id),
    detail: x.extensions?.slice(0, 3).join('  '),
  }));
  items.sort((a, b) => Number(b.active) - Number(a.active));
  items.unshift({ name: 'Otomatik algıla', ico: 'wand-sparkles', id: null });
  const item = await picker('Dil modunu seçin', items, {
    icon: 'braces',
    hint: `${languages.length} dil modu`,
  });
  if (item) {
    const next = item.id || detectLanguage(d.ref.name, d.model.getValue().slice(0, 250));
    d.languagePicked = !!item.id;
    if (!item.id) d.autoLanguage = next;
    E.setModelLanguage(d.model, next);
    d.symbols = null;
    refresh();
  }
  focusEditor();
}

// Hızlı seçiciler ve düzenleyici komutları
async function quickOpen() {
  function entry(ref, doc) {
    const path = io.pathOf(ref, true),
      dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    return {
      name: displayName(ref.name),
      detail: dir || (doc ? 'Açık' : ''),
      active: current() === doc && !!doc,
      search: path + ' ' + ref.name,
      art: () => (doc ? iconOf(doc) : fileIcon(ref.name)),
      ref,
      doc,
    };
  }
  const start = tabs.map(d => entry(d.ref, d));
  const picked = await picker('Dosya adına göre ara…', start, {
    icon: 'file-search',
    hint: root ? 'Dosyalar taranıyor…' : 'Açık dosyalar',
    load: root
      ? async alive => {
          const result = await collect({ tabs, root, alive });
          if (!result) return { items: [] };
          return {
            items: result.items.map(({ ref, doc }) => entry(ref, doc)),
            hint: `${result.items.length} dosya` + (result.limited ? ' · Sınırlı liste' : ''),
          };
        }
      : null,
  });
  if (picked?.doc) activate(picked.doc);
  else if (picked) await openRef(picked.ref);
  else focusEditor();
}
async function outlinePicker() {
  const d = current();
  const item = await picker(
    'Bu dosyadaki simgelere git…',
    getSymbols(d).map(x => ({ ...x, detail: `Satır ${x.line}`, art: () => symbolIcon(x) })),
    { icon: 'list-tree', hint: nameOf(d), empty: 'Bu belgede eşleşen simge bulunamadı.' }
  );
  if (item) jump(d, item.line, item.col);
  else focusEditor();
}
async function gotoLine() {
  const d = current(),
    total = d.model.getLineCount();
  const item = await picker('Satır numarası veya satır:sütun', [], {
    icon: 'text-cursor-input',
    hint: `${total} satır`,
    empty: `1 ile ${total} arasında bir satır numarası girin.`,
    generate: value => {
      const parts = value.match(/^(\d+)(?:[:,](\d*))?$/);
      if (value && !parts) return [];
      let line = parts ? Number(parts[1]) : editor().getPosition().lineNumber;
      if (line < 1 || line > total) return [];
      const col = clamp(Number(parts?.[2]) || 1, 1, d.model.getLineMaxColumn(line));
      return [
        {
          name: `${line}. satıra git` + (col !== 1 ? ` · Sütun ${col}` : ''),
          ico: 'corner-down-left',
          detail: d.model.getLineContent(line).slice(0, 80).trim(),
          line,
          col,
        },
      ];
    },
  });
  if (item) jump(d, item.line, item.col);
  else focusEditor();
}
async function commandPalette() {
  const picked = await picker(
    'Komut ara veya çalıştır…',
    [...actions].map(([id]) => actionItem(id)).filter(x => !x.disabled && x.id !== 'palette'),
    { icon: 'command', hint: 'Komut paleti' }
  );
  if (picked) return picked.run();
  focusEditor();
}
async function keyboardHelp() {
  const list = el('div', 'help-list scroll');
  for (const id of [
    'new',
    'open',
    'folder',
    'save',
    'saveAs',
    'saveAll',
    'close',
    'quick',
    'palette',
    'find',
    'replace',
    'search',
    'goto',
    'symbols',
    'format',
    'comment',
    'mark',
    'markNext',
    'sidebar',
    'split',
    'problems',
    'terminal',
    'newTerminal',
    'panel',
    'servers',
    'wrap',
    'settings',
    'focus',
  ]) {
    const a = actions.get(id);
    list.append(el('div', 'row help-row', el('span', 'grow', a.name.replace('…', '')), shortcut(a.key)));
  }
  for (const [name, key] of [
    ['Sonraki sekme', 'Ctrl+Tab'],
    ['Aynı sözcüğü de seç', 'Ctrl+D'],
    ['Çoklu imleç', 'Alt+Tıklama'],
    ['Satırı taşı', 'Alt+↑/↓'],
    ['Satırı çoğalt', 'Alt+Shift+↑/↓'],
    ['Önerileri göster', 'Ctrl+Boşluk'],
    ['Büyüt / küçült', 'Ctrl +/-'],
    ['Görseli sığdır / gerçek boyut', '0 / 1'],
    ['Görsel veya video: tam ekran', 'F'],
    ['Video: oynat / duraklat', 'Boşluk'],
    ['Video: 5 sn geri / ileri', '← / →'],
    ['Video: sesi aç / kapat', 'M'],
    ['Terminal: seçimi kopyala', 'Ctrl+Shift+C'],
    ['Terminal: yapıştır', 'Ctrl+V'],
  ])
    list.append(el('div', 'row help-row', el('span', 'grow', name), shortcut(key)));
  const body = el('div', 'dialog-body', dialogHeader('Klavye kısayolları', 'keyboard'), list);
  if (!io.desktop)
    body.append(
      el('p', 'footnote', 'Bazı kısayolları tarayıcınız kullanabilir. Bu durumda Dize menülerini kullanın.')
    );
  await modal('help', body, null, 'Klavye kısayolları');
}
function trigger(id) {
  if (compare && id !== 'actions.find' && id !== 'editor.action.selectAll') exitDiff();
  const ed = compare?.view.getModifiedEditor() || editor();
  ed.focus();
  const action = ed.getAction(id);
  if (id === 'editor.action.formatDocument' && !action?.isSupported()) {
    toast('Bu dil modunda otomatik biçimlendirme desteklenmiyor.', 'info');
    return;
  }
  if (action) return action.run();
  ed.trigger('keyboard', id, {});
}
async function clipboard(mode) {
  if (compare) exitDiff();
  const ed = editor(),
    model = current().model,
    sel = ed.getSelection();
  ed.focus();
  try {
    if (mode === 'paste') {
      const text = await io.pasted();
      if (!text || ed.getModel() !== model) return;
      ed.pushUndoStop();
      ed.executeEdits('dize-paste', [{ range: sel, text, forceMoveMarkers: true }]);
      ed.pushUndoStop();
      return;
    }
    let range = sel;
    if (sel.isEmpty()) {
      const l = sel.startLineNumber;
      range =
        l < model.getLineCount()
          ? new monaco.Range(l, 1, l + 1, 1)
          : new monaco.Range(l, 1, l, model.getLineMaxColumn(l));
    }
    const text = model.getValueInRange(range);
    if (!text) return;
    const version = model.getVersionId();
    await io.copied(text);
    if (mode === 'cut' && ed.getModel() === model && model.getVersionId() === version) {
      ed.pushUndoStop();
      ed.executeEdits('dize-cut', [{ range, text: '' }]);
      ed.pushUndoStop();
    }
  } catch (e) {
    toast(
      `Panoya erişilemedi. Ctrl+${{ cut: 'X', copy: 'C', paste: 'V' }[mode]} tuşlarını kullanın.`,
      'info'
    );
  }
}
function defineActions() {
  function add(id, name, ico, key, fn, when = () => true, checked) {
    actions.set(id, { id, name, ico, key, fn, when, checked });
  }
  const file = () => !!current(),
    text = () => file() && !current().media && !!current().model,
    normal = () => text() && !compare,
    canSave = () => !!current()?.model && !current().saving;
  add('new', 'Yeni dosya', 'file-plus-2', 'Ctrl+N', () => newFile());
  add('open', 'Dosya aç…', 'file-up', 'Ctrl+O', async () => loadSelection({ files: await io.openFiles() }));
  add('folder', 'Klasör aç…', 'folder-open', 'Ctrl+K, O', async () =>
    loadSelection({ root: await io.openFolder() })
  );
  add('save', 'Kaydet', 'save', 'Ctrl+S', () => save(), canSave);
  add('saveAs', 'Farklı kaydet…', 'file-down', 'Ctrl+Shift+S', () => save(current(), true), canSave);
  add(
    'saveAll',
    'Tümünü kaydet',
    'save-all',
    'Ctrl+Alt+S',
    () => saveAll(),
    () => tabs.some(t => t.dirty && !t.saving)
  );
  add(
    'reload',
    'Dosyayı yeniden yükle',
    'refresh-ccw',
    '',
    reloadFile,
    () =>
      file() &&
      !current().saving &&
      (!!current().media || ['native', 'disk', 'example'].includes(current().ref.source))
  );
  add('close', 'Sekmeyi kapat', 'x', 'Ctrl+W', () => closeDocs([current()]), file);
  add(
    'closeOthers',
    'Diğer sekmeleri kapat',
    'file-stack',
    '',
    () => closeDocs(tabs.filter(t => t !== current())),
    () => tabs.length > 1
  );
  add('closeAll', 'Tüm sekmeleri kapat', 'files', 'Ctrl+K, W', () => closeDocs([...tabs]), file);
  add('closeFolder', 'Klasörü kapat', 'folder-closed', '', closeFolder, () => !!root);
  add('refresh', 'Klasörü yenile', 'refresh-cw', '', refreshFolder, () => !!root);
  add(
    'collapse',
    'Tümünü daralt',
    'chevrons-down-up',
    '',
    () => {
      expanded.clear();
      if (root) expanded.add(root.key);
      renderTree();
    },
    () => !!root
  );
  add('example', 'Örnek projeyi aç', 'folder-code', '', openExample);
  add(
    'undo',
    'Geri al',
    'undo-2',
    'Ctrl+Z',
    () => trigger('undo'),
    () => normal() && current().model.canUndo()
  );
  add(
    'redo',
    'Yinele',
    'redo-2',
    'Ctrl+Y',
    () => trigger('redo'),
    () => normal() && current().model.canRedo()
  );
  add('cut', 'Kes', 'scissors', 'Ctrl+X', () => clipboard('cut'), normal);
  add('copy', 'Kopyala', 'copy', 'Ctrl+C', () => clipboard('copy'), normal);
  add('paste', 'Yapıştır', 'clipboard', 'Ctrl+V', () => clipboard('paste'), normal);
  add('selectAll', 'Tümünü seç', 'text-select', 'Ctrl+A', () => trigger('editor.action.selectAll'), text);
  add('find', 'Bul', 'search', 'Ctrl+F', () => trigger('actions.find'), text);
  add(
    'replace',
    'Değiştir',
    'replace',
    'Ctrl+H',
    () => trigger('editor.action.startFindReplaceAction'),
    text
  );
  add('search', 'Projede ara', 'search-code', 'Ctrl+Shift+F', () => toolPanel('search'));
  add(
    'format',
    'Belgeyi biçimlendir',
    'align-left',
    'Alt+Shift+F',
    () => trigger('editor.action.formatDocument'),
    normal
  );
  add(
    'comment',
    'Satır yorumunu değiştir',
    'code',
    'Ctrl+/',
    () => trigger('editor.action.commentLine'),
    normal
  );
  add('quick', 'Dosyaya git…', 'file-search', 'Ctrl+P', quickOpen);
  add('palette', 'Komut paleti…', 'command', 'Ctrl+Shift+P', commandPalette);
  add('goto', 'Satıra git…', 'text-cursor-input', 'Ctrl+G', gotoLine, text);
  add('symbols', 'Simgeye git…', 'list-tree', 'Ctrl+Shift+O', outlinePicker, text);
  add(
    'back',
    'Geri',
    'arrow-left',
    'Alt+←',
    () => navigate(-1),
    () => navIndex > 0
  );
  add(
    'forward',
    'İleri',
    'arrow-right',
    'Alt+→',
    () => navigate(1),
    () => navIndex >= 0 && navIndex < nav.length - 1
  );
  add(
    'next',
    'Sonraki sekme',
    'chevron-right',
    'Ctrl+Tab',
    () => cycleTabs(1),
    () => tabs.length > 1
  );
  add(
    'previous',
    'Önceki sekme',
    'chevron-left',
    'Ctrl+Shift+Tab',
    () => cycleTabs(-1),
    () => tabs.length > 1
  );
  add('files', 'Dosyalar', 'files', 'Ctrl+Shift+E', () => toolPanel('files'));
  add('changes', 'Değişiklikler', 'git-compare', '', () => toolPanel('changes'));
  add('bookmarks', 'Yer imleri', 'bookmark', '', () => toolPanel('bookmarks'));
  add('mark', 'Yer imini aç/kapat', 'bookmark-plus', 'Ctrl+F2', () => toggleMark(), normal);
  add('markNext', 'Sonraki yer imi', 'bookmark', 'F4', nextMark, file);
  add('clearMarks', 'Tüm yer imlerini kaldır', 'list-restart', '', clearMarks, () =>
    tabs.some(t => t.marks.length)
  );
  add(
    'compare',
    'Değişiklikleri karşılaştır',
    'file-diff',
    '',
    () => openDiff(),
    () => current()?.dirty
  );
  add(
    'sidebar',
    'Kenar çubuğu',
    'panel-left',
    'Ctrl+B',
    () => {
      showSide(!sidebar);
      if (!sidebar) focusEditor();
    },
    undefined,
    () => sidebar
  );
  add(
    'problems',
    'Sorunlar paneli',
    'circle-alert',
    'Ctrl+Shift+M',
    () => showProblems(),
    undefined,
    () => bottom === 'issues'
  );
  add(
    'panel',
    'Alt panel',
    'panel-bottom',
    'Ctrl+J',
    () => development.toggle(),
    undefined,
    () => !!bottom
  );
  add(
    'terminal',
    'Terminali aç/kapat',
    'square-terminal',
    'Ctrl+`',
    () => development.toggle('terminal'),
    undefined,
    () => bottom === 'terminal'
  );
  add('newTerminal', 'Yeni terminal', 'square-plus', 'Ctrl+Shift+`', () => development.newTerminal());
  add('cmd', 'Yeni CMD', 'square-terminal', '', () => development.newTerminal('cmd'));
  add('powershell', 'Yeni PowerShell', 'terminal', '', () => development.newTerminal('powershell'));
  add(
    'servers',
    'Sunucular',
    'server',
    'Ctrl+Shift+J',
    () => development.toggle('servers'),
    undefined,
    () => bottom === 'servers'
  );
  add('newServer', 'Sunucu başlat…', 'play', '', () => development.newServer());
  add(
    'split',
    'Düzenleyiciyi böl',
    'columns-2',
    'Ctrl+\\',
    () => toggleSplit(),
    file,
    () => split
  );
  add(
    'focus',
    'Odak modu',
    'maximize-2',
    'F11',
    () => setFocusMode(),
    undefined,
    () => focusMode
  );
  add(
    'wrap',
    'Satır kaydırma',
    'wrap-text',
    'Alt+Z',
    () => {
      config.wrap = !config.wrap;
      applyConfig();
      focusEditor();
    },
    undefined,
    () => config.wrap
  );
  add(
    'minimap',
    'Kod haritası',
    'map',
    '',
    () => {
      config.minimap = !config.minimap;
      applyConfig();
    },
    undefined,
    () => config.minimap
  );
  add('theme', 'Temayı değiştir', 'sun-moon', '', () => {
    config.theme = config.theme === 'dark' ? 'light' : 'dark';
    applyConfig();
    focusEditor();
  });
  add('increase', 'Yazıyı büyüt', 'a-arrow-up', 'Ctrl++', () => adjustFont(1));
  add('decrease', 'Yazıyı küçült', 'a-arrow-down', 'Ctrl+-', () => adjustFont(-1));
  add('reset', 'Yazı boyutunu sıfırla', 'type', 'Ctrl+0', () => adjustFont(0));
  add('language', 'Dil modu…', 'braces', 'Ctrl+K, M', chooseLanguage, normal);
  add('indent', 'Girintiyi ayarla…', 'indent-increase', '', chooseIndent, normal);
  add('eol', 'Satır sonu…', 'corner-down-left', '', chooseEol, normal);
  add('encoding', 'Dosya kodlaması…', 'file-type-2', '', chooseEncoding, normal);
  add('settings', 'Ayarlar', 'settings', 'Ctrl+,', () => settings(applyConfig));
  add('keys', 'Klavye kısayolları', 'keyboard', 'Ctrl+K, S', keyboardHelp);
  add('about', 'Dize hakkında', 'info', '', about);
  if (io.desktop) add('quit', 'Çıkış', 'x', 'Alt+F4', requestClose);
}
function actionItem(id) {
  if (!id) return null;
  const a = actions.get(id);
  return {
    id,
    name: a.name,
    ico: a.ico,
    key: a.key,
    run: () => run(id),
    disabled: !a.when(),
    checked: a.checked?.(),
  };
}
function run(id) {
  const action = actions.get(id);
  if (action?.when()) return attempt(action.fn)();
}
function updateActions() {
  for (const b of all('[data-action]')) {
    const id = b.dataset.action,
      a = actions.get(id);
    if (!a) continue;
    const enabled = a.when();
    b.disabled = !enabled;
    if (!b.title) b.title = a.name + (a.key ? ` (${a.key})` : '');
    if (!b.hasAttribute('aria-label')) b.setAttribute('aria-label', a.name);
    if (b.classList.contains('rail-btn')) {
      const active = sidebar && id === panel;
      b.classList.toggle('selected', active);
      if (['files', 'changes', 'bookmarks', 'search'].includes(id)) b.setAttribute('aria-pressed', active);
      if (id === 'changes') {
        const n = tabs.filter(t => t.dirty).length;
        if (n) b.dataset.count = n;
        else delete b.dataset.count;
      }
    }
    if (a.checked) {
      b.setAttribute('aria-pressed', a.checked());
      b.classList.toggle('toggled', a.checked());
    }
  }
}
const menus = {
  Dosya: [
    'new',
    'open',
    'folder',
    null,
    'save',
    'saveAs',
    'saveAll',
    'reload',
    null,
    'close',
    'closeAll',
    'closeFolder',
    null,
    'settings',
    ...(io.desktop ? [null, 'quit'] : []),
  ],
  Düzenle: [
    'undo',
    'redo',
    null,
    'cut',
    'copy',
    'paste',
    'selectAll',
    null,
    'find',
    'replace',
    'search',
    null,
    'comment',
    'format',
  ],
  Görünüm: [
    'palette',
    null,
    'files',
    'changes',
    'bookmarks',
    'sidebar',
    'problems',
    'split',
    'focus',
    null,
    'wrap',
    'minimap',
    'theme',
    null,
    'increase',
    'decrease',
    'reset',
  ],
  Git: [
    'back',
    'forward',
    null,
    'quick',
    'goto',
    'symbols',
    null,
    'previous',
    'next',
    null,
    'mark',
    'markNext',
  ],
  Terminal: ['terminal', 'newTerminal', 'cmd', 'powershell', null, 'servers', 'newServer'],
  Yardım: ['keys', 'example', null, 'about'],
};
function installMenus() {
  for (const [label, ids] of Object.entries(menus)) {
    const b = btn('menu-button', '', () => menu(b, ids.map(actionItem)), label);
    b.setAttribute('aria-haspopup', 'menu');
    b.onmouseenter = () => {
      if (menuOpen() && $('#menus .pressed') && !b.classList.contains('pressed')) b.click();
    };
    $('#menus').append(b);
  }
  const short = {
    mobileMenu: [
      'new',
      'open',
      'folder',
      'save',
      'saveAs',
      null,
      'undo',
      'redo',
      'find',
      'replace',
      'search',
      'palette',
      'terminal',
      'servers',
      null,
      'wrap',
      'settings',
      'keys',
      'about',
    ],
    tabMore: [
      'new',
      'open',
      'saveAs',
      'saveAll',
      'reload',
      null,
      'find',
      'replace',
      'format',
      'compare',
      'wrap',
      'language',
      null,
      'close',
      'closeOthers',
      'closeAll',
    ],
    fileMore: ['new', 'open', 'folder', null, 'refresh', 'collapse', 'closeFolder', null, 'example'],
  };
  for (const [name, ids] of Object.entries(short)) {
    const b = $('#' + name);
    b.onclick = () => menu(b, ids.map(actionItem));
  }
  for (const b of all('[data-action]')) {
    b.onmousedown = e => {
      if (e.button === 0) e.preventDefault();
    };
    b.onclick = () => run(b.dataset.action);
  }
}
let chord = 0;
function onKey(e) {
  if (!ready || e.isComposing || modalOpen()) return;
  const stop = () => {
    e.stopPropagation();
    e.preventDefault();
  };
  if (menuKeys(e)) {
    stop();
    return;
  }
  const ctrl = e.ctrlKey || e.metaKey,
    alt = e.altKey,
    shift = e.shiftKey;
  let code = e.code || '',
    key = e.key || '',
    id;
  if (e.getModifierState('AltGraph')) return;
  if (ctrl && !alt && (code === 'Backquote' || code === 'KeyJ')) {
    stop();
    if (!e.repeat)
      run(code === 'Backquote' ? (shift ? 'newTerminal' : 'terminal') : shift ? 'servers' : 'panel');
    return;
  }
  if (development.inside(e) && !(ctrl && shift && (code === 'KeyP' || code === 'KeyM'))) return;
  if (chord && performance.now() - chord < 2200 && !['Control', 'Shift', 'Alt', 'Meta'].includes(key)) {
    chord = 0;
    toast('');
    stop();
    id = { KeyO: 'folder', KeyS: 'keys', KeyM: 'language', KeyW: 'closeAll' }[code];
    if (id) run(id);
    return;
  }
  if (ctrl && !alt) {
    if (code === 'KeyK' && !shift) {
      stop();
      chord = performance.now();
      toast('Ctrl+K · O: Klasör aç   S: Kısayollar   M: Dil modu   W: Tümünü kapat', 'info', 2200);
      return;
    }
    if (key === '+' || code === 'NumpadAdd' || (code === 'Equal' && key === '=')) id = 'increase';
    else if (key === '-' || code === 'NumpadSubtract') id = 'decrease';
    else if (key === ',' && !shift) id = 'settings';
    else if (key === '/') id = 'comment';
    else if (key === '\\') id = 'split';
    else if (shift)
      id = {
        KeyE: 'files',
        KeyO: 'symbols',
        KeyS: 'saveAs',
        KeyP: 'palette',
        KeyF: 'search',
        KeyM: 'problems',
        Tab: 'previous',
        KeyN: 'new',
      }[code];
    else
      id = {
        KeyN: 'new',
        KeyO: 'open',
        KeyS: 'save',
        KeyP: 'quick',
        KeyB: 'sidebar',
        KeyG: 'goto',
        KeyF: 'find',
        KeyH: 'replace',
        KeyW: 'close',
        Comma: 'settings',
        Digit0: 'reset',
        Tab: 'next',
        Backslash: 'split',
        F2: 'mark',
        PageDown: 'next',
        PageUp: 'previous',
      }[code];
  } else if (alt && !ctrl) {
    if (shift && code === 'KeyF') id = 'format';
    if (!shift) id = { KeyZ: 'wrap', ArrowLeft: 'back', ArrowRight: 'forward' }[code];
  } else if (alt && ctrl && code === 'KeyS') id = 'saveAll';
  else if (!ctrl && !alt && !shift) {
    id = { F1: 'palette', F4: 'markNext', F11: 'focus' }[code];
    if (key === 'Escape') {
      if (
        $('.find-widget.visible') ||
        $('.suggest-widget.visible') ||
        $('.monaco-hover.visible') ||
        $('.quick-input-widget:not([style*="display: none"])')
      )
        return;
      if (compare) {
        stop();
        exitDiff();
        return;
      }
      if (focusMode) {
        stop();
        setFocusMode(false);
        return;
      }
      if (narrow() && sidebar) {
        stop();
        showSide(false);
        return;
      }
      if (e.target === $('#query')) {
        stop();
        focusEditor();
        return;
      }
    }
  }
  if (id) {
    stop();
    if (!e.repeat || ['increase', 'decrease', 'next', 'previous'].includes(id)) {
      if (['search', 'files'].includes(id)) toolPanel(id, true);
      else run(id);
    }
  }
}
function installEvents() {
  installMenus();
  installSashes();
  window.addEventListener('keydown', onKey, true);
  $('#shade').onclick = () => showSide(false);
  $('#outlineToggle').onclick = () => {
    config.outline = !config.outline;
    renderOutline();
    persist();
  };
  $('#tabs').onwheel = e => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      $('#tabs').scrollLeft += e.deltaY;
      e.preventDefault();
    }
  };
  $('#tabStrip').ondblclick = e => {
    if (e.target === $('#tabs') || e.target === $('#tabStrip')) run('new');
  };
  $('#diffClose').onclick = () => exitDiff();
  $('#diffPrev').onclick = () => compare?.view.goToDiff('previous');
  $('#diffNext').onclick = () => compare?.view.goToDiff('next');
  E.onDidChangeMarkers(() => renderIssues());
  E.registerEditorOpener({
    openCodeEditor(_src, target, selection) {
      const doc = tabs.find(t => t.model?.uri.toString() === target.toString());
      if (!doc) return false;
      if (selection)
        jump(
          doc,
          selection.startLineNumber || selection.lineNumber,
          selection.startColumn || selection.column
        );
      else activate(doc);
      return true;
    },
  });
  const fileDrag = e => Array.from(e.dataTransfer?.types || []).includes('Files');
  let dragTimer;
  window.addEventListener(
    'dragover',
    e => {
      if (!fileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!ready || modalOpen()) return;
      e.dataTransfer.dropEffect = 'copy';
      $('#drop').hidden = false;
      clearTimeout(dragTimer);
      dragTimer = setTimeout(() => ($('#drop').hidden = true), 250);
    },
    true
  );
  window.addEventListener(
    'drop',
    attempt(async e => {
      if (!fileDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      $('#drop').hidden = true;
      if (!ready || modalOpen()) return;
      const selection = await io.dropped(e.dataTransfer);
      await loadSelection(selection);
    }),
    true
  );
  if (io.desktop) io.onRequestClose(attempt(requestClose));
  else
    window.addEventListener('beforeunload', e => {
      if (tabs.some(t => t.dirty || t.saving)) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
}
async function start() {
  document.documentElement.dataset.theme = config.theme;
  fillIcons();
  defineActions();
  await Promise.allSettled([
    document.fonts.load('15px "JetBrains Mono"', 'Dize ğış'),
    document.fonts.load('14px "Inter"', 'Dize ığş'),
  ]);
  initMonaco();
  sizeColumns();
  working = makePane(0);
  development = makeDevelopment({ folder: () => root, show: showBottom, hide: () => showBottom(false) });
  search = makeSearch(
    () => ({ tabs: [...tabs], root }),
    async (doc, ref, line, col, len) => {
      if (!doc || !tabs.includes(doc)) doc = await getDocument(ref);
      jump(doc, line, col, len);
    }
  );
  installEvents();
  applyConfig();
  showSide(sidebar);
  refresh();
  try {
    const startup = await io.boot();
    if (startup.root || startup.files?.length) await loadSelection(startup);
    else {
      if (config.sampleAtStart) await openExample();
      else newFile();
      if (startup.warning) toast(startup.warning, 'error');
    }
  } catch (e) {
    reportError(e);
  }
  ready = true;
  $('#loading').hidden = true;
  $('#app').classList.add('ready');
  if (current()) focusEditor();
}
start().catch(e => {
  console.error(e);
  $('#loading').textContent = 'Dize açılamadı. Güncel WebView2 veya bir masaüstü tarayıcısı kullanın.';
  reportError(e);
});
