import { samples } from 'dize:assets';
import { displayName, el, btn, modal, dialogHeader, dismiss, ask } from './ui.js';

const MB = 1024 * 1024;
export const MAX = 8 * MB;
const scanLimit = MB;
export const encodings = ['UTF-8', 'UTF-8 BOM', 'UTF-16 LE', 'UTF-16 BE', 'Windows-1254'];
const hiddenFolders = new Set(['.git', '.svn', '.hg', 'node_modules']);
const binaryExt =
  /\.(png|apng|jpe?g|jfif|pjpeg|webp|m4v|mov|ogv|webm|ico|bmp|gif|tiff?|heic|avif|mp[34]|avi|wav|flac|ogg|pdf|docx?|xlsx?|pptx?|zip|7z|gz|rar|exe|dll|class|bin|ttf|woff2?|otf|wasm|obj|pdb|glb|iso|sqlite3?|pyc|jar|mkv|psd)$/i;
let sequence = 0;
export const nextKey = () => `local-${++sequence}`;
const bridge = globalThis.chrome?.webview;
export const desktop = !!(
  bridge?.postMessage &&
  bridge?.addEventListener &&
  location.origin === 'https://dize.invalid'
);
const topLevel = window.self === window.top;
const useHandles = !desktop && topLevel && globalThis.isSecureContext;
const pending = new Map();
let closeHandler;
export function onRequestClose(fn) {
  closeHandler = fn;
}
if (desktop)
  bridge.addEventListener('message', ev => {
    const msg = ev.data;
    if (msg?.event === 'requestClose') {
      closeHandler?.();
      return;
    }
    if (!pending.has(msg?.id)) return;
    const job = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) job.reject(new Error(msg.error));
    else job.resolve(msg.result ?? null);
  });
export function call(method, args = {}, objects) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const data = { id, method, ...args };
    try {
      if (objects) bridge.postMessageWithAdditionalObjects(data, objects);
      else bridge.postMessage(data);
    } catch (e) {
      pending.delete(id);
      reject(e);
    }
  });
}
export function setDirty(dirty) {
  if (desktop) bridge.postMessage({ id: 0, method: 'state', dirty });
}
export function setTheme(theme) {
  if (desktop) bridge.postMessage({ id: 0, method: 'theme', light: theme === 'light' });
}
export function quit() {
  if (desktop) bridge.postMessage({ id: 0, method: 'quit' });
}
export function pasted() {
  if (desktop) return call('paste');
  return navigator.clipboard.readText();
}
export function copied(text) {
  if (desktop) return call('copy', { text });
  return navigator.clipboard.writeText(text);
}
const cmpr = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
function sorted(items) {
  return items.sort((a, b) =>
    a.kind !== b.kind ? (a.kind === 'dir' ? -1 : 1) : cmpr.compare(a.name, b.name)
  );
}
export function ancestors(ref) {
  let chain = [];
  for (let p = ref; p; p = p.parent) chain.unshift(p);
  return chain;
}
export function pathOf(ref, short = false) {
  if (!ref) return '';
  if (!short && ref.hint) return displayName(ref.hint);
  const parts = ancestors(ref).map(x => x.name);
  return displayName((parts.length > 1 && short ? parts.slice(1) : parts).join('/'));
}
export function belongs(ref, root) {
  return root && ref && ancestors(ref)[0]?.key === root.key;
}
export function shouldSkip(ref) {
  return ref.kind === 'dir'
    ? hiddenFolders.has(ref.name.toLowerCase())
    : binaryExt.test(ref.name) || ref.size > scanLimit;
}
function fromTree(name, paths, source) {
  const root = { name, kind: 'dir', key: nextKey(), source, children: [] };
  const files = [];
  for (const [path, content] of paths) {
    const parts = path.split('/').filter(Boolean);
    let parent = root;
    if (parts.slice(0, -1).some(k => hiddenFolders.has(k.toLowerCase()))) continue;
    for (let i = 0; i < parts.length; i++) {
      const leaf = i === parts.length - 1,
        name = parts[i];
      let item = parent.children.find(a => a.name === name);
      if (!item) {
        item = { name, source, parent, kind: leaf ? 'file' : 'dir', key: nextKey() };
        parent.children.push(item);
        if (!leaf) item.children = [];
        else {
          item.content = content;
          item.size = content.size;
          files.push(item);
        }
      }
      parent = item;
    }
  }
  const sort = dir => {
    sorted(dir.children);
    dir.children.filter(p => p.kind === 'dir').forEach(sort);
  };
  sort(root);
  return { root, files };
}
export function example() {
  const { root, files } = fromTree('palet-studio', Object.entries(samples), 'example');
  return {
    root,
    files: ['main.js', 'style.css', 'index.html'].map(name => files.find(x => x.name === name)),
  };
}
function nativeRef(data, parent) {
  return data ? { ...data, parent, source: 'native' } : null;
}
function browserRef(handle, parent) {
  return {
    key: nextKey(),
    name: handle.name,
    kind: handle.kind === 'directory' ? 'dir' : 'file',
    source: 'disk',
    handle,
    parent,
  };
}
function snapshot(content) {
  return {
    key: nextKey(),
    source: 'snapshot',
    kind: 'file',
    content,
    name: content.name,
    size: content.size,
  };
}
function nativeSelection(data = {}) {
  return {
    root: nativeRef(data.root),
    files: (data.files || []).map(x => nativeRef(x)),
    warning: data.warning,
  };
}
export async function boot() {
  return desktop ? nativeSelection(await call('hello')) : { files: [] };
}
function inputFiles(directory) {
  return new Promise(resolve => {
    const pick = document.createElement('input');
    pick.type = 'file';
    pick.multiple = true;
    if (directory) pick.setAttribute('webkitdirectory', '');
    pick.hidden = true;
    document.body.append(pick);
    const done = () => {
      const files = Array.from(pick.files);
      pick.remove();
      resolve(files);
    };
    pick.addEventListener('change', done, { once: true });
    pick.addEventListener('cancel', done, { once: true });
    pick.click();
  });
}
export async function openFiles() {
  if (desktop) return ((await call('pick')) || []).map(x => nativeRef(x));
  if (useHandles && window.showOpenFilePicker) {
    try {
      return (await window.showOpenFilePicker({ multiple: true })).map(h => browserRef(h));
    } catch (e) {
      if (e.name !== 'SecurityError') throw e;
    }
  }
  return (await inputFiles(false)).map(snapshot);
}
export async function openFolder() {
  if (desktop) return nativeRef(await call('folder'));
  if (useHandles && window.showDirectoryPicker) {
    try {
      return browserRef(await window.showDirectoryPicker({ mode: 'read' }));
    } catch (e) {
      if (e.name !== 'SecurityError') throw e;
    }
  }
  const files = await inputFiles(true);
  if (!files.length) return null;
  const name = files[0].webkitRelativePath.split('/')[0];
  return fromTree(
    name,
    files.map(f => [f.webkitRelativePath.slice(name.length + 1), f]),
    'snapshot'
  ).root;
}
export async function dropped(dt) {
  const objects = Array.from(dt.files),
    items = Array.from(dt.items).filter(x => x.kind === 'file');
  if (desktop && bridge.postMessageWithAdditionalObjects && objects.length) {
    return nativeSelection(await call('drop', {}, objects.slice(0, 33)));
  }
  if (useHandles && items.length && items[0].getAsFileSystemHandle) {
    const entries = (await Promise.all(items.slice(0, 33).map(i => i.getAsFileSystemHandle())))
      .filter(Boolean)
      .map(h => browserRef(h));
    if (entries.length)
      return { root: entries.find(x => x.kind === 'dir'), files: entries.filter(x => x.kind === 'file') };
  }
  return { files: objects.map(snapshot) };
}
export async function childrenOf(dir, force = false) {
  if (dir.children && (!force || !['disk', 'native'].includes(dir.source))) return dir.children;
  if (dir.waiting) return dir.waiting;
  const load = async () => {
    const previous = new Map((dir.children || []).map(x => [x.name, x]));
    let list = [];
    if (dir.source === 'native') {
      const { items, limited } = await call('list', { key: dir.key });
      dir.limited = limited;
      list = items.map(item => nativeRef(item, dir));
    } else if (dir.source === 'disk') {
      dir.limited = false;
      for await (const handle of dir.handle.values()) {
        if (handle.kind === 'directory' && hiddenFolders.has(handle.name.toLowerCase())) continue;
        if (list.length === 5000) {
          dir.limited = true;
          break;
        }
        list.push(browserRef(handle, dir));
      }
    }
    for (let i = 0; i < list.length; i++) {
      const item = list[i],
        old = previous.get(item.name);
      if (old && old.kind === item.kind && (dir.source === 'disk' || item.key === old.key)) {
        const key = old.key;
        Object.assign(old, item, { key });
        list[i] = old;
      }
    }
    dir.children = sorted(list);
    return dir.children;
  };
  dir.waiting = load();
  try {
    return await dir.waiting;
  } finally {
    delete dir.waiting;
  }
}
export async function sameRef(a, b) {
  if (!a || !b) return false;
  if (a.key === b.key) return true;
  if (a.source !== 'disk' || b.source !== 'disk' || a.name.toLowerCase() !== b.name.toLowerCase())
    return false;
  try {
    return await a.handle.isSameEntry(b.handle);
  } catch {
    return false;
  }
}
// İlgili alt klasörü yenile, ağaç ve sekmeler aynı belgeyi göstersin.
export async function attachToRoot(ref, root) {
  if (!root || !['native', 'disk'].includes(root.source) || root.source !== ref.source) return null;
  let path;
  if (root.source === 'native') {
    const prefix = root.hint.replaceAll('\\', '/').replace(/\/+$/, '') + '/';
    const target = ref.hint.replaceAll('\\', '/');
    if (!target.toLowerCase().startsWith(prefix.toLowerCase())) return null;
    path = target.slice(prefix.length).split('/');
  } else path = await root.handle.resolve(ref.handle);
  if (!path?.length) return null;
  let at = root;
  for (const name of path) {
    const nodes = await childrenOf(at, true);
    at = nodes.find(i => i.name === name) || nodes.find(i => i.name.toLowerCase() === name.toLowerCase());
    if (!at) return null;
  }
  return at;
}
function fromBase64(s) {
  const raw = atob(s),
    bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
function toBase64(bytes) {
  const blocks = [];
  for (let i = 0; i < bytes.length; i += 24576)
    blocks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return blocks.join('');
}
function binaryError() {
  throw new Error('Bu dosya ikili veri içeriyor veya metin kodlaması desteklenmiyor.');
}
export function decode(bytes) {
  let encoding = 'UTF-8',
    text;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'UTF-16 LE';
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'UTF-16 BE';
  else if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encoding = 'UTF-8 BOM';
  else if (bytes.includes(0)) binaryError();
  try {
    const charset = encoding.startsWith('UTF-16') ? encoding.replace(' ', '').toLowerCase() : 'utf-8';
    text = new TextDecoder(charset, { fatal: true }).decode(bytes);
  } catch {
    if (encoding !== 'UTF-8') binaryError();
    try {
      encoding = 'Windows-1254';
      text = new TextDecoder('windows-1254', { fatal: true }).decode(bytes);
    } catch {
      binaryError();
    }
  }
  if (text.includes('\0')) binaryError();
  let odd = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 8 || (c > 13 && c < 32)) odd++;
  }
  if (odd > Math.min(200, text.length / 120)) binaryError();
  const mixed = /\r(?!\n)/.test(text) || (/\r\n/.test(text) && /(^|[^\r])\n/.test(text));
  return { text, encoding, mixed };
}
let winBytes;
export function encode(text, encoding) {
  if (text.length > MAX) throw new Error('Bir dosya en çok 8 MiB olabilir.');
  let data;
  if (encoding.startsWith('UTF-16')) {
    const le = encoding.endsWith('LE');
    data = new Uint8Array((text.length + 1) * 2);
    const view = new DataView(data.buffer);
    view.setUint16(0, 0xfeff, le);
    for (let i = 0; i < text.length; i++) view.setUint16((i + 1) * 2, text.charCodeAt(i), le);
  } else if (encoding === 'Windows-1254') {
    if (!winBytes) {
      winBytes = new Map();
      const dec = new TextDecoder('windows-1254');
      for (let i = 0; i < 256; i++) {
        const c = dec.decode(Uint8Array.of(i));
        if (c !== '�') winBytes.set(c, i);
      }
    }
    data = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      const n = winBytes.get(text[i]);
      if (n === undefined)
        throw new Error(
          'Bazı karakterler Windows-1254 ile yazılamıyor. Alt çubuktan UTF-8’i seçip tekrar kaydedin.'
        );
      data[i] = n;
    }
  } else data = new TextEncoder().encode((encoding === 'UTF-8 BOM' ? '\uFEFF' : '') + text);
  if (data.length > MAX) throw new Error('Bir dosya en çok 8 MiB olabilir.');
  return data;
}
async function stamp(file, bytes) {
  if (globalThis.crypto?.subtle && file.size <= MAX) {
    const hash = await crypto.subtle.digest('SHA-256', bytes || (await file.arrayBuffer()));
    return toBase64(new Uint8Array(hash));
  }
  return `${file.size}:${file.lastModified}`;
}
export async function read(ref, scan = false) {
  if (ref.source === 'example') {
    if (typeof ref.content !== 'string') binaryError();
    return { text: ref.content, encoding: 'UTF-8' };
  }
  const limit = scan ? scanLimit : MAX;
  if (ref.source === 'native') {
    const { data, stamp } = await call('read', { key: ref.key, scan });
    return { ...decode(fromBase64(data)), stamp };
  }
  const file = ref.source === 'disk' ? await ref.handle.getFile() : ref.content;
  if (file.size > limit) throw new Error('Bu dosya 8 MiB sınırını aşıyor.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { ...decode(bytes), stamp: scan ? null : await stamp(file, bytes) };
}
function manualCopy(text) {
  const t = el('textarea', 'copy-field');
  t.readOnly = true;
  t.value = text;
  t.spellcheck = false;
  const title = 'Metni dışarı aktar';
  const box = el(
    'div',
    'dialog-body',
    dialogHeader(title, 'file-down'),
    el(
      'p',
      'explanation',
      'Bu gömülü önizleme diske yazamıyor. Metni kopyalayın veya Dize.html dosyasını indirip ayrı bir tarayıcı penceresinde açın.'
    ),
    t,
    el(
      'div',
      'modal-actions row',
      btn('action-button', '', () => dismiss(), 'Kapat'),
      btn(
        'action-button primary',
        '',
        async e => {
          const b = e.currentTarget;
          t.select();
          try {
            await navigator.clipboard.writeText(text);
            b.textContent = 'Kopyalandı';
          } catch {
            b.textContent = document.execCommand('copy') ? 'Kopyalandı' : 'Ctrl+C ile kopyalayın';
          }
        },
        'Metni kopyala'
      )
    )
  );
  const p = modal('prompt copy-dialog', box, t, title);
  t.select();
  return p;
}
async function conflictChoice(name) {
  return ask(
    'Dosya dışarıda değişti',
    `“${displayName(name)}” son okumanızdan sonra değiştirilmiş veya silinmiş. Üzerine yazarsanız diğer değişiklikler kaybolabilir.`,
    [
      ['İptal', null],
      ['Üzerine yaz', 'replace', 'danger'],
      ['Farklı kaydet', 'as', 'primary'],
    ]
  );
}
export async function write({ ref, name, text, encoding, stamp: original, as, folder, others }) {
  const data = encode(text, encoding);
  let nameHint = name;
  if (desktop) {
    const params = {
      name: nameHint,
      key: !as && ref.source === 'native' ? ref.key : null,
      folder: folder?.source === 'native' ? folder.key : null,
      avoid: others.filter(x => x.source === 'native').map(x => x.key),
      data: toBase64(data),
      stamp: original,
    };
    let result = await call('save', params);
    if (result?.conflict) {
      const answer = await conflictChoice(name);
      if (!answer) return null;
      if (answer === 'as') params.key = null;
      else params.stamp = result.stamp;
      result = await call('save', params);
      if (result?.conflict) throw new Error('Dosya tekrar değişti. Lütfen yeniden kaydetmeyi deneyin.');
    }
    if (!result) return null;
    return { ref: nativeRef(result.file), stamp: result.stamp };
  }
  if (useHandles && window.showSaveFilePicker) {
    let target = !as && ref.source === 'disk' ? ref : null;
    if (target) {
      let current;
      try {
        current = await stamp(await target.handle.getFile());
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e;
      }
      if (current !== original) {
        const answer = await conflictChoice(name);
        if (!answer) return null;
        if (answer === 'as' || !current) target = null;
      }
    }
    if (!target) {
      const params = { suggestedName: nameHint };
      if (folder?.handle) params.startIn = folder.handle;
      target = browserRef(await window.showSaveFilePicker(params));
    }
    for (const other of others)
      if (await sameRef(target, other))
        throw new Error('Bu dosya başka bir sekmede açık. Önce o sekmeyi kapatın.');
    const stream = await target.handle.createWritable();
    try {
      await stream.write(data);
      await stream.close();
    } catch (e) {
      try {
        await stream.abort();
      } catch {}
      throw e;
    }
    return { ref: target, stamp: await stamp(new File([data], target.name), data) };
  }
  if (!topLevel) {
    await manualCopy(text);
    return null;
  }
  const blob = new File([data], nameHint, { type: 'application/octet-stream' });
  const link = el('a');
  link.download = nameHint;
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  const done = await ask(
    'Kopyayı indir',
    `Tarayıcı doğrudan dosyaya yazamadığı için “${displayName(nameHint)}” dosyasının indirilmesi istendi. Özgün dosya değişmedi. İndirme tamamlandı mı?`,
    [
      ['Hayır', false],
      ['Evet', true, 'primary'],
    ],
    'download'
  );
  return done ? { ref: snapshot(blob), downloaded: true } : null;
}
