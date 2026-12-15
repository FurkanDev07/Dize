import { el, btn, icon, displayName, ext, clamp, empty, toast } from './ui.js';
import * as io from './io.js';

const formats = {
  png: 'image/png',
  apng: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  pjpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
};
export function format(name) {
  if (!name.includes('.')) return null;
  const key = ext(name);
  return Object.hasOwn(formats, key) ? formats[key] : null;
}
export function svg(ref) {
  return /\.svg$/i.test(ref.name);
}
export function svgImage(text) {
  const blob = new Blob([text], { type: 'image/svg+xml' });
  return { url: URL.createObjectURL(blob), type: blob.type, size: blob.size };
}
export async function readMedia(ref) {
  const type = format(ref.name);
  if (ref.source === 'native') return io.call('media', { key: ref.key });
  let file;
  if (ref.source === 'example') {
    if (svg(ref)) return svgImage(ref.content);
    const raw = atob(ref.content.data);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    file = new Blob([bytes], { type });
  } else file = ref.handle ? await ref.handle.getFile() : ref.content;
  if (!file) throw new Error('Medya dosyasına erişilemiyor.');
  if (file.type !== type) file = file.slice(0, file.size, type);
  return { url: URL.createObjectURL(file), size: file.size, type };
}
export function releaseMedia(source) {
  if (!source) return;
  if (source.url.startsWith('blob:')) URL.revokeObjectURL(source.url);
  else if (io.desktop) io.call('mediaDrop', { text: source.url }).catch(() => {});
}
function prettyBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) {
    i++;
    bytes /= 1024;
  }
  return bytes.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' ' + units[i];
}
function clock(s) {
  if (!Number.isFinite(s)) return '';
  const seconds = Math.floor(s % 60);
  return `${Math.floor(s / 60)}:${String(seconds).padStart(2, '0')}`;
}
export function mediaStatus(doc) {
  const source = doc.media;
  const video = source.type.startsWith('video/');
  const parts = [ext(doc.ref.name).toUpperCase()];
  if (source.width) parts.push(`${source.width} × ${source.height}`);
  if (video && source.duration) parts.push(clock(source.duration));
  parts.push(prettyBytes(source.size));
  return [icon(video ? 'film' : 'image', 14), parts.join('   ·   ')];
}

// Her bölme kendi görünümünü saklar; dosya URL'si sekmeye aittir. Önizleme
// değiştirildiğinde görünmeyen oynatıcı durur, konum ve ölçek korunur.
export function mountMedia(pane, doc, activate, update) {
  const source = doc.media,
    video = source.type.startsWith('video/');
  const states = (doc.mediaStates ||= []);
  const state = (states[pane.index] ||= {
    fit: true,
    scale: 1,
    x: 0,
    y: 0,
    angle: 0,
    time: 0,
    rate: 1,
    volume: 1,
    muted: false,
  });
  const host = el('div', 'media-view ' + (video ? 'video-mode' : 'image-mode'));
  const frame = el('div', 'media-frame');
  const media = el(video ? 'video' : 'img', 'media-content');
  const wait = el('div', 'media-wait', el('span', 'spinner'));
  host.tabIndex = 0;
  host.setAttribute('aria-label', (video ? 'Video: ' : 'Görsel: ') + displayName(doc.ref.name));
  const focus = () => host.focus({ preventScroll: true });
  host.addEventListener('focusin', activate);
  host.addEventListener(
    'pointerdown',
    e => {
      activate();
      if ((e.target === media && !video) || e.target === frame) focus();
    },
    true
  );
  frame.append(media);
  host.append(frame, wait);
  pane.host.append(host);
  let disposed = false,
    ready = false,
    resize,
    zoom,
    paint;
  media.hidden = true;
  const error = () => {
    if (disposed) return;
    wait.hidden = true;
    media.hidden = true;
    ready = false;
    host.querySelector('.media-tools')?.remove();
    const message = video ? 'Video oynatılamıyor' : 'Görsel açılamadı';
    host.querySelector('.media-failure')?.remove();
    const reason = video
      ? 'Dosya bozuk olabilir veya video ya da ses biçimi bu sistemde desteklenmiyor. MP4 (H.264) veya WebM deneyin.'
      : 'Dosya bozuk veya bu görüntü biçimi desteklenmiyor.';
    const wrap = empty(video ? 'file-video' : 'file-image', message, reason);
    wrap.classList.add('media-failure');
    host.append(wrap);
  };
  media.onerror = error;
  function loaded(width, height) {
    if (disposed) return;
    if (!width || !height) {
      error();
      return;
    }
    source.width = width;
    source.height = height;
    ready = true;
    wait.hidden = true;
    media.hidden = false;
    update();
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await (video ? media : host).requestFullscreen();
    } catch {
      toast('Tam ekran için Dize’yi kendi penceresinde açın.', 'info');
    }
  }
  if (video) {
    media.controls = true;
    media.playsInline = true;
    media.preload = 'metadata';
    media.controlsList = 'nodownload noremoteplayback';
    media.disablePictureInPicture = true;
    media.onloadedmetadata = () => {
      if (disposed) return;
      source.duration = media.duration;
      media.volume = state.volume;
      media.muted = state.muted;
      media.playbackRate = state.rate;
      if (state.time > 0 && state.time < media.duration) media.currentTime = state.time;
      loaded(media.videoWidth, media.videoHeight);
    };
    host.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey || !ready) return;
      if (e.code === 'KeyF') {
        if (!e.repeat) fullscreen();
      } else if (e.code === 'KeyM') media.muted = !media.muted;
      else if (e.code === 'Space' || e.code === 'KeyK')
        media.paused ? media.play().catch(() => {}) : media.pause();
      else if (['ArrowLeft', 'ArrowRight'].includes(e.code))
        media.currentTime = clamp(
          media.currentTime + (e.code === 'ArrowLeft' ? -5 : 5),
          0,
          media.duration || 0
        );
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
  } else {
    media.draggable = false;
    media.alt = displayName(doc.ref.name);
    let drag = null;
    const fitValue = () => {
      const w = state.angle % 180 ? source.height : source.width,
        h = state.angle % 180 ? source.width : source.height;
      return Math.min(
        svg(doc.ref) ? 10 : 1,
        Math.max(24, frame.clientWidth - 54) / w,
        Math.max(24, frame.clientHeight - 42) / h
      );
    };
    const fit = () => {
      state.fit = true;
      state.x = state.y = 0;
      paint();
      focus();
    };
    const percent = btn('media-percent', 'Gerçek boyut (%100)', () => zoom(1), '100%');
    const fitButton = btn(
      'media-act row',
      'Pencereye sığdır',
      fit,
      icon('scan', 16),
      el('span', '', 'Sığdır')
    );
    const tool = (title, glyph, fn) => btn('btn', title, fn, icon(glyph, 16));
    const divider = () => el('span', 'tool-break');
    const bar = el(
      'div',
      'media-tools row',
      tool('Uzaklaştır (−)', 'minus', () => zoom(state.scale / 1.25)),
      percent,
      tool('Yakınlaştır (+)', 'plus', () => zoom(state.scale * 1.25)),
      divider(),
      fitButton,
      tool('Sağa döndür', 'rotate-cw', () => {
        state.angle = (state.angle + 90) % 360;
        fit();
      }),
      divider(),
      tool('Tam ekran (F)', 'maximize', fullscreen)
    );
    host.append(bar);
    paint = () => {
      if (!ready || disposed || !frame.clientWidth) return;
      const { width, height } = source;
      if (state.fit) state.scale = fitValue();
      const zoomedWidth = (state.angle % 180 ? height : width) * state.scale,
        zoomedHeight = (state.angle % 180 ? width : height) * state.scale;
      const dx = Math.max(0, (zoomedWidth - frame.clientWidth) / 2),
        dy = Math.max(0, (zoomedHeight - frame.clientHeight) / 2);
      state.x = clamp(state.x, -dx, dx);
      state.y = clamp(state.y, -dy, dy);
      media.style.imageRendering = state.scale >= 5 && !svg(doc.ref) ? 'pixelated' : 'auto';
      media.style.transform = `translate(-50%,-50%) translate(${state.x}px,${state.y}px) rotate(${state.angle}deg) scale(${state.scale})`;
      percent.textContent =
        (100 * state.scale).toLocaleString('tr-TR', { maximumFractionDigits: state.scale < 0.1 ? 1 : 0 }) +
        '%';
      frame.classList.toggle('pannable', dx + dy > 0);
      fitButton.classList.toggle('on', state.fit);
    };
    zoom = (scale, clientX, clientY) => {
      if (!ready) return;
      const bounds = frame.getBoundingClientRect();
      const ax = clientX == null ? 0 : clientX - bounds.left - bounds.width / 2,
        ay = clientY == null ? 0 : clientY - bounds.top - bounds.height / 2;
      const next = clamp(scale, Math.min(0.025, fitValue()), 32),
        ratio = next / state.scale;
      state.x = ax - (ax - state.x) * ratio;
      state.y = ay - (ay - state.y) * ratio;
      state.scale = next;
      state.fit = false;
      paint();
      focus();
    };
    frame.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        if (e.deltaY) zoom(state.scale * (e.deltaY > 0 ? 0.83 : 1 / 0.83), e.clientX, e.clientY);
      },
      { passive: false }
    );
    frame.ondblclick = e => {
      if (state.fit) zoom(Math.abs(state.scale - 1) < 0.01 ? 2 : 1, e.clientX, e.clientY);
      else fit();
    };
    frame.onpointerdown = e => {
      if (!ready || e.button !== 0) return;
      frame.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX - state.x, y: e.clientY - state.y };
      frame.classList.add('dragging');
    };
    frame.onpointermove = e => {
      if (drag?.id === e.pointerId) {
        state.x = e.clientX - drag.x;
        state.y = e.clientY - drag.y;
        paint();
      }
    };
    frame.onlostpointercapture = () => {
      drag = null;
      frame.classList.remove('dragging');
    };
    media.onload = () => {
      loaded(media.naturalWidth, media.naturalHeight);
      paint();
    };
    resize = new ResizeObserver(paint);
    resize.observe(frame);
    host.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') zoom(state.scale * 1.25);
      else if (e.key === '-') zoom(state.scale * 0.8);
      else if (e.key === '0') fit();
      else if (e.key === '1') zoom(1);
      else if (e.code === 'KeyF') {
        if (!e.repeat) fullscreen();
      } else if (e.key.startsWith('Arrow')) {
        state.x += e.key === 'ArrowLeft' ? 48 : e.key === 'ArrowRight' ? -48 : 0;
        state.y += e.key === 'ArrowUp' ? 48 : e.key === 'ArrowDown' ? -48 : 0;
        paint();
      } else return;
      e.preventDefault();
    };
  }
  media.src = source.url;
  return {
    host,
    focus,
    adjust(by) {
      if (zoom) zoom(by === 0 ? 1 : state.scale * (by > 0 ? 1.25 : 0.8));
    },
    dispose() {
      disposed = true;
      resize?.disconnect();
      media.onerror = null;
      media.onload = null;
      if (video) {
        media.onloadedmetadata = null;
        if (ready)
          Object.assign(state, {
            time: media.currentTime,
            volume: media.volume,
            muted: media.muted,
            rate: media.playbackRate,
          });
        media.pause();
        media.removeAttribute('src');
        media.load();
      }
      host.remove();
    },
  };
}
