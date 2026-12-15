// Dize 1.2.1 • Windows terminali ve geliştirme sunucuları.
// Tarayıcı sürümü işletim sistemi işlemi başlatmaz; yalnız masaüstü ileti köprüsü kullanılır.
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { config } from './editor.js';
import * as io from './io.js';
import { makePython, interpreterBox, pythonBadge } from './python.js';
import {
  $,
  all,
  el,
  btn,
  icon,
  attempt,
  clamp,
  displayName,
  fileIcon,
  menu,
  modal,
  dismiss,
  dialogHeader,
  modalOpen,
  ask,
  toast,
  reportError,
} from './ui.js';

const shellName = s => (s === 'cmd' ? 'CMD' : 'PowerShell');
const serverName = record => record.mode === 'python' ? `Python ${record.info.pythonVersion}` :
  record.mode === 'site' ? 'Statik site' : shellName(record.shell);
const abbreviate = p => p.split(/[\\/]/).filter(Boolean).pop() || p;
const isServer = r => r.mode === 'site' || r.mode === 'command' || r.mode === 'python';
const tool = (title, glyph, action, extra = '') =>
  btn('panel-control ' + extra, title, attempt(action), icon(glyph, 15));
const plus = (caption, action) =>
  btn('new-service row', caption, attempt(action), icon('plus', 15), caption);
function palette() {
  return config.theme === 'dark'
    ? {
        background: '#191919',
        foreground: '#dce0d7',
        cursor: '#8cd24e',
        cursorAccent: '#191919',
        selectionBackground: '#64933987',
        black: '#252525',
        red: '#ff7d8f',
        green: '#8cd24e',
        yellow: '#f4ca83',
        blue: '#83b7ff',
        magenta: '#c39aff',
        cyan: '#74d6eb',
        white: '#fdfffb',
        brightBlack: '#999f91',
        brightRed: '#ff9eaf',
        brightGreen: '#aee377',
        brightYellow: '#ffe1a2',
        brightBlue: '#98c5ff',
        brightMagenta: '#d1b1ff',
        brightCyan: '#87f2f0',
        brightWhite: '#fdfffb',
      }
    : {
        background: '#fdfffb',
        foreground: '#252525',
        cursor: '#3b7019',
        cursorAccent: '#fdfffb',
        selectionBackground: '#8cd24e5a',
        black: '#191919',
        red: '#b42b51',
        green: '#197652',
        yellow: '#946719',
        blue: '#215cbb',
        magenta: '#82259a',
        cyan: '#0f7587',
        white: '#74778a',
        brightBlack: '#666c89',
        brightRed: '#c63052',
        brightGreen: '#08704c',
        brightYellow: '#ad6811',
        brightBlue: '#164cce',
        brightMagenta: '#7334be',
        brightCyan: '#007b92',
        brightWhite: '#20243c',
      };
}
const font = () => clamp(config.font - 1, 12, 22);
const platformMessage = (name, ico, hint) =>
  el(
    'div',
    'desktop-hint row',
    el('div', 'hint-icon', icon(ico, 21)),
    el(
      'div',
      '',
      el('strong', '', name + ' · Windows sürümü'),
      el('p', '', hint + ' ZIP’i ayıklayıp Dize.exe’yi açın.')
    )
  );

export function makeDevelopment({ folder, show, hide }) {
  const sessions = [],
    termPane = $('#terminalPane'),
    serversPane = $('#serversPane'),
    tools = $('#panelTools'),
    home = $('#terminalHome');
  let selected = null,
    currentPanel = false,
    lastPanel = 'terminal',
    creating = false,
    serial = 0,
    raf = 0,
    lastShell = 'cmd';
  const python = makePython();
  const runtime = pythonBadge(python, attempt(() => newServer()));
  const running = () => sessions.filter(x => x.active);
  const servers = () => sessions.filter(isServer);
  const terminals = () => sessions.filter(x => x.mode !== 'site');
  const nativeFolder = () => (folder()?.source === 'native' ? folder() : null);
  if (!io.desktop) {
    home.append(
      platformMessage('Terminal', 'terminal', 'CMD ve PowerShell komutları tarayıcıda çalıştırılamaz.')
    );
    serversPane.append(
      platformMessage('Sunucular', 'server', 'Yerel sunucuları yönetmek için masaüstü uygulaması gerekir.')
    );
  } else {
    const cmd = btn(
      'shell-choice row',
      'CMD başlat',
      attempt(() => newTerminal('cmd')),
      icon('square-terminal', 16),
      'CMD'
    );
    const ps = btn(
      'shell-choice row',
      'PowerShell başlat',
      attempt(() => newTerminal('powershell')),
      icon('terminal', 16),
      'PowerShell'
    );
    home.append(el('div', 'terminal-start row', cmd, ps));
  }
  const focusTerm = () => {
    if (currentPanel === 'terminal' && !modalOpen() && selected?.terminal) selected.terminal.focus();
  };
  const fit = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (
        currentPanel !== 'terminal' ||
        !selected?.fit ||
        selected.mount.hidden ||
        !selected.mount.clientWidth
      )
        return;
      const size = selected.fit.proposeDimensions();
      if (!size) return;
      const cols = clamp(size.cols, 10, 480),
        rows = clamp(size.rows, 3, 180);
      if (selected.terminal.cols !== cols || selected.terminal.rows !== rows)
        selected.terminal.resize(cols, rows);
    });
  };
  const resizer = new ResizeObserver(fit);
  resizer.observe(termPane);
  function switchPanel(name, defaultSession = false) {
    currentPanel = name;
    if (io.desktop && name === 'servers') python.ensure();
    if (name) lastPanel = name;
    const p = { terminal: termPane, servers: serversPane, issues: $('#issues') };
    for (const [key, section] of Object.entries(p)) section.hidden = key !== name;
    for (const b of all('[data-bottom]')) {
      const active = b.dataset.bottom === name;
      b.classList.toggle('current', active);
      b.setAttribute('aria-selected', active);
    }
    if (!name) return;
    paint();
    if (name === 'terminal') {
      if (!selected && defaultSession && io.desktop && !creating) attempt(() => newTerminal(lastShell))();
      else {
        fit();
        focusTerm();
      }
    }
  }
  for (const b of all('[data-bottom]')) b.onclick = () => show(b.dataset.bottom, true);
  $('#closeBottom').onclick = () => hide();
  $('#enlargePanel').onclick = () => {
    expandPanel(!$('#diagnostics').classList.contains('panel-large'));
    focusTerm();
  };
  function expandPanel(big) {
    $('#diagnostics').classList.toggle('panel-large', big);
    const b = $('#enlargePanel');
    b.replaceChildren(icon(big ? 'chevron-down' : 'chevron-up', 16));
    b.title = big ? 'Paneli küçült' : 'Paneli genişlet';
    b.setAttribute('aria-label', b.title);
    fit();
  }
  $('#resizeBottom').addEventListener('pointerdown', () => expandPanel(false));
  function toggle(name) {
    const visible = currentPanel && !$('#app').classList.contains('zen');
    if (!name) {
      if (visible) hide();
      else show(lastPanel, false);
      return;
    }
    if (visible && currentPanel === name) hide();
    else show(name, true);
  }
  function setSelected(rec, activate = true) {
    selected = rec;
    if (activate) show('terminal');
    else paint();
  }
  function appearance() {
    for (const rec of sessions) {
      if (!rec.terminal) continue;
      rec.terminal.options.theme = palette();
      rec.terminal.options.fontSize = font();
    }
    fit();
  }
  function badges() {
    const tc = terminals().filter(t => t.active).length,
      sc = servers().filter(s => s.active).length;
    $('#terminalRunning').hidden = tc === 0;
    $('#serverCount').hidden = sc === 0;
    $('#serverCount').textContent = String(sc);
    const b = $('#serverBadge');
    b.replaceChildren(icon('server', 14), sc ? String(sc) : '');
    b.classList.toggle('has-running', sc > 0);
    b.title = sc ? `Sunucular · ${sc} çalışıyor` : 'Sunucular (Ctrl+Shift+J)';
    $('#terminalBadge').classList.toggle('has-running', tc > 0);
  }
  function paint() {
    badges();
    if (!currentPanel) return;
    tools.replaceChildren();
    if (!io.desktop) return;
    if (currentPanel === 'terminal') {
      home.hidden = !!selected;
      for (const rec of terminals()) if (rec.mount) rec.mount.hidden = selected !== rec;
      if (selected) {
        const button = btn(
          'session-select row',
          selected.info.directory,
          () => {
            menu(
              button,
              terminals().map(t => ({
                name: t.label + (t.active ? '' : ' · Kapandı'),
                checked: t === selected,
                ico: 'square-terminal',
                run: () => setSelected(t),
              }))
            );
          },
          icon(selected.shell === 'cmd' ? 'square-terminal' : 'terminal', 15),
          el('span', 'ell', selected.label),
          icon('chevron-down', 13)
        );
        if (!selected.active) button.classList.add('ended');
        tools.append(button);
      }
      const selectShell = tool(
        'Kabuk ve klasör seç',
        'chevron-down',
        () => {
          menu(selectShell, [
            { name: 'Yeni CMD', ico: 'square-terminal', run: () => newTerminal('cmd') },
            { name: 'Yeni PowerShell', ico: 'terminal', run: () => newTerminal('powershell') },
            null,
            { name: 'Klasör seçerek CMD aç…', ico: 'folder', run: () => chooseDirectory('cmd') },
            {
              name: 'Klasör seçerek PowerShell aç…',
              ico: 'folder',
              run: () => chooseDirectory('powershell'),
            },
          ]);
        },
        'term-chooser'
      );
      tools.append(
        tool(
          'Yeni terminal (' + shellName(lastShell) + ')',
          'plus',
          () => newTerminal(lastShell),
          'term-add'
        ),
        selectShell
      );
      if (selected) {
        if (!selected.active)
          tools.append(tool('Yeniden başlat', 'rotate-ccw', () => restart(selected), 'term-restart'));
        tools.append(
          tool(
            'Terminali temizle',
            'eraser',
            () => {
              selected.terminal.clear();
              focusTerm();
            },
            'term-clear'
          ),
          tool(
            selected.active ? 'Oturumu sonlandır' : 'Oturumu kapat',
            'trash-2',
            () => closeTerm(selected),
            'term-end'
          )
        );
      }
      fit();
    }
    if (currentPanel === 'servers') {
      tools.append(runtime, plus('Sunucu başlat', () => newServer()));
      listServers();
    }
  }
  function listServers() {
    const scroll = serversPane.scrollTop;
    serversPane.replaceChildren();
    const list = servers();
    if (!list.length) {
      const detail = el(
        'div',
        '',
        el('strong', '', 'Yerel geliştirme sunucuları'),
        el('p', '', 'Python ile bir siteyi önizleyin, bir .py dosyası başlatın veya kendi komutunuzu kullanın.')
      );
      serversPane.append(el('div', 'desktop-hint row', el('div', 'hint-icon', icon('server', 20)), detail));
      return;
    }
    for (const rec of list) {
      const root = rec.info.directory;
      const live = rec.active && rec.listening;
      const label = rec.active
        ? live
          ? 'Çalışıyor'
          : 'Port bekleniyor'
        : rec.code
          ? 'Çıkış: ' + rec.code
          : 'Durduruldu';
      const led = el(
        'span',
        'service-state row ' + (rec.active ? (live ? 'ok' : 'wait') : ''),
        el('i', ''),
        label
      );
      const title = el('div', 'service-label row', el('strong', 'ell', displayName(abbreviate(root))), led);
      const address = btn(
        'service-address row',
        rec.info.url,
        attempt(() => io.call('serverOpen', { session: rec.info.id })),
        `127.0.0.1:${rec.info.port}`,
        icon('arrow-up-right', 13)
      );
      address.disabled = !live;
      const link = el(
        'div',
        'service-url row',
        address,
        tool('Adresi kopyala', 'copy', async () => {
          await io.copied(rec.info.url);
          toast('Sunucu adresi kopyalandı.', 'ok', 1700);
        })
      );
      rec.hitsNode = el('span', 'service-hits', `${rec.requests || 0} istek`);
      const caption = el(
        'div',
        'service-caption ell',
        serverName(rec) + '  ·  ',
        rec.mode === 'python'
          ? rec.info.scriptName ? displayName(rec.info.scriptName) : el('span', '', 'http.server  ·  ', rec.hitsNode)
          : rec.command || rec.hitsNode
      );
      const summary = el('div', 'service-summary', title, caption);
      summary.title = displayName(root) + (rec.command ? '\n' + rec.command : '') +
        (rec.info.pythonExecutable ? '\n' + displayName(rec.info.pythonExecutable) : '');
      const controls = el('div', 'service-controls row');
      if (rec.terminal)
        controls.append(
          tool('Terminal çıktısını göster', 'square-terminal', () => setSelected(rec), 'open-log')
        );
      if (rec.active) {
        controls.append(
          tool('Yeniden başlat', 'refresh-cw', () => restart(rec), 'restart-server'),
          btn(
            'service-toggle stop row',
            'Durdur',
            attempt(() => stop(rec)),
            icon('square', 12),
            el('span', '', 'Durdur')
          )
        );
      } else
        controls.append(
          tool('Listeden kaldır', 'trash-2', () => remove(rec), 'remove-server'),
          btn(
            'service-toggle row',
            'Başlat',
            attempt(() => restart(rec)),
            icon('play', 12),
            el('span', '', 'Başlat')
          )
        );
      serversPane.append(
        el(
          'div',
          'service-entry',
          el('div', 'service-glyph', rec.mode === 'python' ? fileIcon('sunucu.py') :
            icon(rec.mode === 'site' ? 'globe' : 'square-terminal', 17)),
          summary,
          link,
          controls
        )
      );
    }
    serversPane.scrollTop = scroll;
  }
  async function paste(rec, text) {
    if (!text || !rec.active || rec.mode === 'python') return;
    const id = rec.info.id;
    if (text.length > 262144) {
      toast('Pano içeriği terminal için çok uzun.', 'error');
      return;
    }
    if (/[\x00-\x08\x0a-\x1f\x7f]/.test(text)) {
      const ok = await ask(
        'Terminale yapıştırılsın mı?',
        `Panodaki metin birden fazla satır veya kontrol karakteri içeriyor. Yapıştırınca komutlar çalışabilir.\n\n${text.slice(0, 280)}${text.length > 280 ? '…' : ''}`,
        [
          ['İptal', false],
          ['Yapıştır', true, 'primary'],
        ],
        'clipboard'
      );
      if (!ok) return;
    }
    if (rec.active && rec.info.id === id) {
      rec.terminal.paste(text);
      focusTerm();
    }
  }
  function initTerminal(rec) {
    const logOnly = rec.mode === 'python';
    const terminal = new Terminal({
      cols: rec.initial.cols,
      rows: rec.initial.rows,
      fontFamily: '"JetBrains Mono", Consolas, monospace',
      fontSize: font(),
      fontWeight: '400',
      lineHeight: 1.24,
      scrollback: 5000,
      theme: palette(),
      cursorBlink: !logOnly,
      disableStdin: logOnly,
      cursorStyle: 'block',
      allowTransparency: false,
      convertEol: logOnly,
      allowProposedApi: false,
      linkHandler: { activate: () => {}, allowNonHttpProtocols: false },
      windowsPty: logOnly ? undefined : { backend: 'conpty', buildNumber: rec.info.windowsBuild || 19045 },
      scrollOnUserInput: true,
      minimumContrastRatio: 2.5,
    });
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    const mount = el('div', 'console-mount');
    mount.hidden = currentPanel !== 'terminal';
    termPane.append(mount);
    Object.assign(rec, { terminal, fit: fitAddon, mount });
    terminal.open(mount);
    terminal.textarea?.setAttribute('aria-label', rec.label + ' • ' + displayName(rec.info.directory));
    // Sunucular panelinden başlatılan oturumda karakter boyutu ilk çizimde kesinleşir.
    const once = terminal.onRender(() => {
      once.dispose();
      if (selected === rec) fit();
    });
    function send(method, data) {
      if (!rec.active) return;
      const id = rec.info.id;
      io.call(method, { session: id, ...data }).catch(e => {
        if (rec.active && rec.info.id === id) reportError(e);
      });
    }
    if (!logOnly) {
      terminal.onData(text => send('sessionInput', { text }));
      terminal.onResize(({ cols, rows }) => send('sessionResize', { cols, rows }));
    }
    mount.addEventListener(
      'paste',
      e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        attempt(() => paste(rec, e.clipboardData?.getData('text/plain') || ''))();
      },
      true
    );
    terminal.attachCustomKeyEventHandler(e => {
      const copy = e.ctrlKey && e.code === 'KeyC' && (e.shiftKey || terminal.hasSelection());
      const pasteNow = (e.ctrlKey && e.code === 'KeyV') || (e.shiftKey && e.code === 'Insert');
      if (pasteNow && logOnly) return false;
      if (!copy && !pasteNow) return true;
      if (e.type === 'keydown') {
        e.preventDefault();
        if (copy) {
          const text = terminal.getSelection();
          if (text) attempt(() => io.copied(text))();
          terminal.clearSelection();
        } else attempt(async () => paste(rec, await io.pasted()))();
      }
      return false;
    });
    mount.oncontextmenu = e => {
      e.preventDefault();
      menu(
        mount,
        [
          {
            name: 'Kopyala',
            ico: 'copy',
            key: 'Ctrl+Shift+C',
            disabled: !terminal.hasSelection(),
            run: () => io.copied(terminal.getSelection()),
          },
          {
            name: 'Yapıştır',
            disabled: logOnly,
            ico: 'clipboard',
            key: 'Ctrl+V',
            run: async () => paste(rec, await io.pasted()),
          },
          null,
          { name: 'Tümünü seç', ico: 'text-select', run: () => terminal.selectAll() },
          {
            name: 'Terminali temizle',
            ico: 'eraser',
            run: () => {
              terminal.clear();
              focusTerm();
            },
          },
        ],
        e
      );
    };
  }
  function finish(rec, code) {
    rec.active = false;
    rec.code = code;
    rec.listening = false;
    clearTimeout(rec.timer);
    if (rec.terminal) {
      rec.terminal.options.disableStdin = true;
      rec.terminal.options.cursorBlink = false;
      rec.terminal.write(
        '\r\n\x1b[0m\x1b[90m[' +
          (code == null ? 'Oturum durduruldu' : 'Oturum kapandı · Çıkış kodu: ' + code) +
          ']\x1b[0m\r\n'
      );
    }
    paint();
  }
  // Bir sonraki veri bloğunu ancak xterm bir öncekini işledikten sonra iste.
  async function pump(rec, id) {
    if (!rec.active || id !== rec.info.id) return;
    try {
      const frame = await io.call('sessionRead', { session: id });
      if (!rec.active || id !== rec.info.id) return;
      if (frame.output && rec.terminal) await new Promise(done => rec.terminal.write(frame.output, done));
      if (!rec.active || id !== rec.info.id) return;
      if (frame.finished) {
        finish(rec, frame.exitCode);
        if (rec.mode === 'python' && frame.exitCode)
          toast(`Python sunucusu ${frame.exitCode} hata koduyla kapandı. Terminal çıktısını kontrol edin.`, 'error', 5500);
        return;
      }
      if (rec.mode === 'python' && rec.info.scriptName && !frame.listening && !rec.portHint &&
          performance.now() - rec.started > 10000 && currentPanel === 'servers') {
        rec.portHint = true;
        toast(`127.0.0.1:${rec.info.port} henüz hazır değil. Betiğin HOST ve PORT ayarlarını ve terminal çıktısını kontrol edin.`, 'info', 6000);
      }
      rec.requests = frame.requests;
      if (rec.hitsNode) rec.hitsNode.textContent = `${rec.requests} istek`;
      if (rec.listening !== frame.listening) {
        rec.listening = frame.listening;
        paint();
      }
      rec.timer = setTimeout(
        () => pump(rec, id),
        rec.mode === 'site'
          ? 750
          : frame.output
            ? 8
            : currentPanel === 'terminal' && selected === rec
              ? 32
              : 120
      );
    } catch (e) {
      if (!rec.active || id !== rec.info.id || rec.busy) return;
      if (!rec.warned) {
        rec.warned = true;
        reportError(e);
      }
      rec.timer = setTimeout(() => pump(rec, id), 1200);
    }
  }
  function dimensions() {
    const width = termPane.clientWidth || $('#workspace').clientWidth;
    return {
      cols: clamp(Math.floor((width - 30) / (font() * 0.6)), 10, 480),
      rows: clamp(Math.floor(($('#diagnostics').clientHeight - 52) / (font() * 1.57)), 3, 180),
    };
  }
  async function start(spec, reuse = null) {
    if (!io.desktop) {
      show(spec.mode === 'terminal' ? 'terminal' : 'servers');
      return;
    }
    if (creating) return;
    creating = true;
    const prior = selected;
    let info;
    try {
      const initial = dimensions();
      info = await io.call('sessionStart', { ...spec, ...initial });
      const rec = reuse || { serial: ++serial };
      rec.terminal?.dispose();
      rec.mount?.remove();
      Object.assign(rec, {
        info,
        initial,
        ...spec,
        terminal: null,
        mount: null,
        active: true,
        code: null,
        listening: info.mode === 'site',
        requests: 0,
        warned: false,
        started: performance.now(),
        portHint: false,
      });
      rec.label = info.mode === 'python' ? `Python · :${info.port}` :
        info.mode === 'command'
          ? `${shellName(info.shell)} · :${info.port}`
          : `${shellName(info.shell)} ${rec.serial}`;
      if (info.mode !== 'site') {
        initTerminal(rec);
        if (info.mode === 'terminal' || !selected || selected === rec) selected = rec;
      }
      if (!reuse) sessions.push(rec);
      const target =
        spec.mode === 'terminal' || (reuse && currentPanel === 'terminal') ? 'terminal' : 'servers';
      show(target);
      pump(rec, info.id);
      if (target === 'terminal') {
        fit();
        focusTerm();
      }
    } catch (e) {
      if (info) await io.call('sessionStop', { session: info.id }).catch(() => {});
      selected = prior;
      paint();
      throw e;
    } finally {
      creating = false;
    }
  }
  async function stop(rec) {
    if (!rec?.active || rec.busy) return;
    rec.busy = true;
    try {
      await io.call('sessionStop', { session: rec.info.id });
      if (rec.active) finish(rec, null);
    } finally {
      rec.busy = false;
    }
  }
  async function restart(rec) {
    if (!rec || rec.busy || creating) return;
    const { mode, shell, folder, port, command, pythonKey, scriptKey } = rec;
    const active = rec.active;
    if (active) await stop(rec);
    if (active && (mode === 'command' || mode === 'python')) await new Promise(r => setTimeout(r, 220));
    if (!rec.active && sessions.includes(rec)) await start({ mode, shell, folder, port, command, pythonKey, scriptKey }, rec);
  }
  function remove(rec) {
    if (!rec || rec.active) return;
    clearTimeout(rec.timer);
    rec.terminal?.dispose();
    rec.mount?.remove();
    const idx = sessions.indexOf(rec);
    if (idx >= 0) sessions.splice(idx, 1);
    if (selected === rec) selected = terminals().at(-1) || null;
    paint();
    fit();
    focusTerm();
  }
  async function closeTerm(rec) {
    if (rec.active) await stop(rec);
    if (!isServer(rec)) remove(rec);
    else {
      selected =
        terminals()
          .filter(t => t !== rec)
          .at(-1) || null;
      show('servers');
    }
  }
  async function chooseDirectory(shell) {
    const ref = await io.openFolder();
    if (ref) await newTerminal(shell, ref);
  }
  async function newTerminal(shell = lastShell, root = nativeFolder()) {
    show('terminal');
    if (!io.desktop) return;
    lastShell = shell;
    await start({ mode: 'terminal', shell, folder: root?.key || null });
  }
  async function newServer(root = nativeFolder()) {
    show('servers');
    if (!io.desktop || creating) return;
    await serverForm(
      root,
      servers()
        .filter(s => s.active)
        .map(s => s.info.port),
      spec => start(spec),
      python
    );
  }
  async function confirmExit() {
    const count = running().length;
    if (!count && !creating) return true;
    return !!(await ask(
      'Çalışan oturumlar sonlandırılsın mı?',
      `Dize kapandığında açık terminal ve yerel sunucular (${count}) durdurulur.`,
      [
        ['İptal', false, 'primary'],
        ['Durdur ve çık', true, 'danger'],
      ],
      'terminal'
    ));
  }
  return {
    switchPanel,
    toggle,
    newTerminal,
    newServer,
    appearance,
    confirmExit,
    inside: e => !!e.target.closest?.('.console-mount'),
  };
}

function serverForm(root, ports, connect, python) {
  const heading = 'Yerel sunucu başlat';
  const title = dialogHeader(heading, 'server');
  const body = el('div', 'dialog-body', title);
  const form = el('div', 'service-form');
  const group = el('div', 'service-types row');
  let mode = null,
    script = null,
    launching = false,
    choosing = false,
    preset = 'vite',
    shell = 'cmd';
  const portByMode = {};
  const site = btn('type-pick row', 'Statik site', () => setMode('site'), icon('globe', 16), 'Statik site');
  site.id = 'modeSite';
  const custom = btn(
    'type-pick row',
    'Özel komut',
    () => setMode('command'),
    icon('square-terminal', 16),
    'Özel komut'
  );
  custom.id = 'modeCommand';
  const py = btn('type-pick row', 'Python', () => setMode('python'), fileIcon('server.py'), 'Python');
  py.id = 'modePython';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Sunucu türü');
  group.append(py, site, custom);
  const path = el('span', 'ell grow');
  const choose = btn(
    'path-select row',
    'Klasör seç',
    attempt(async () => {
      const dir = await io.openFolder();
      if (dir) {
        if (dir.key !== root?.key) script = null;
        root = dir;
        pathValue();
        renderScript();
        feedback.textContent = '';
      }
    }),
    icon('folder', 16),
    path,
    icon('folder-open', 16)
  );
  const pathValue = () => {
    path.textContent = root ? io.pathOf(root) : 'Proje klasörü seçin…';
    path.title = path.textContent;
  };
  pathValue();
  const portInput = el('input', 'form-input');
  portInput.setAttribute('aria-label', 'Port');
  portInput.type = 'number';
  portInput.min = 1024;
  portInput.max = 65535;
  portInput.id = 'servicePort';
  const origin = el('span', 'origin-label', 'http://127.0.0.1:');
  const command = el('input', 'form-input');
  command.type = 'text';
  command.maxLength = 4096;
  command.spellcheck = false;
  command.autocomplete = 'off';
  command.id = 'serviceCommand';
  command.placeholder = 'Başlatma komutunuz';
  command.setAttribute('aria-label', 'Başlatma komutu');
  const pyKind = el('select', 'form-input');
  pyKind.id = 'pythonKind';
  pyKind.setAttribute('aria-label', 'Python başlatma türü');
  for (const [key, label] of [['http', 'HTTP önizlemesi'], ['script', 'Python dosyası (.py)']]) {
    const item = el('option', '', label);
    item.value = key;
    pyKind.append(item);
  }
  const pyRow = el('div', 'shell-row py-kind', el('strong', '', 'Başlatma türü'), pyKind);
  const scriptName = el('span', 'ell grow');
  const scriptPick = btn('path-select row', 'Sunucu dosyasını seç', async () => {
    if (!root) {
      feedback.textContent = 'Önce proje klasörünü seçin.';
      choose.focus();
      return;
    }
    if (choosing || launching) return;
    choosing = true;
    syncButton();
    feedback.textContent = '';
    const folder = root.key;
    try {
      const selected = await io.call('pythonScript', { folder });
      if (selected && root?.key === folder) script = selected;
    } catch (err) {
      feedback.textContent = err.message;
    } finally {
      choosing = false;
      renderScript();
    }
  }, fileIcon('server.py'), scriptName, icon('folder-open', 16));
  scriptPick.id = 'pythonScript';
  const scriptRow = el('div', 'folder-row', el('strong', '', 'Sunucu dosyası'), scriptPick);
  const shellSelect = el('select', 'form-input');
  shellSelect.id = 'serviceShell';
  shellSelect.setAttribute('aria-label', 'Komut kabuğu');
  for (const s of ['cmd', 'powershell']) {
    const o = el('option', '', shellName(s));
    o.value = s;
    shellSelect.append(o);
  }
  shellSelect.onchange = () => {
    shell = shellSelect.value;
  };
  const templates = el('div', 'row presets');
  function setPort(start) {
    while (ports.includes(start) && start < 65535) start++;
    portInput.value = String(start);
  }
  function setPreset(kind, updatePort = true) {
    preset = kind;
    if (updatePort) setPort(kind === 'vite' ? 5173 : kind === 'npm' ? 3000 : 8000);
    if (kind === 'vite') command.value = 'npm run dev -- --host 127.0.0.1 --port ' + portInput.value;
    if (kind === 'npm') command.value = 'npm start';
    if (kind === 'other' && updatePort) {
      command.value = '';
      command.focus();
    }
    for (const b of templates.children) b.classList.toggle('chosen', b.dataset.kind === kind);
  }
  for (const [k, label] of [
    ['vite', 'Vite'],
    ['npm', 'npm start'],
    ['other', 'Özel'],
  ]) {
    const b = btn('preset', '', () => setPreset(k), label);
    b.dataset.kind = k;
    templates.append(b);
  }
  portInput.oninput = () => {
    if (mode === 'command' && preset === 'vite') setPreset('vite', false);
  };
  command.oninput = () => setPreset('other', false);
  const commandBox = el(
    'div',
    'command-box',
    el('div', 'row command-label', el('strong', 'grow', 'Başlatma komutu'), templates),
    command
  );
  const shellRow = el('div', 'shell-row', el('strong', '', 'Kabuk'), shellSelect);
  const help = el('p', 'service-help'),
    feedback = el('div', 'form-error');
  feedback.setAttribute('role', 'alert');
  function syncButton() {
    launch.disabled = launching || choosing || (mode === 'python' && (python.state.pending || !python.state.current));
  }
  function renderScript() {
    const isScript = mode === 'python' && pyKind.value === 'script';
    scriptRow.hidden = !isScript;
    scriptName.textContent = script ? displayName(script.name) : 'Projeden bir .py dosyası seçin…';
    scriptName.title = scriptName.textContent;
    if (mode === 'python') {
      help.textContent = isScript
        ? 'Yalnızca güvendiğiniz dosyaları çalıştırın. Betiğinizin Dize’den aldığı HOST (127.0.0.1) ve PORT değerlerini kullanması gerekir.'
        : 'Python yalnızca bu bilgisayarda önizleme yapar. Ana sayfa index.html’dir. Bir .py dosyası çalıştırmak için başlatma türünü değiştirin.';
    }
    syncButton();
  }
  pyKind.onchange = () => { feedback.textContent = ''; renderScript(); };
  const launch = btn(
    'action-button primary row',
    'Başlat',
    async () => {
      feedback.textContent = '';
      const port = Number(portInput.value);
      if (!root || root.source !== 'native') {
        feedback.textContent = 'Bir proje klasörü seçin.';
        choose.focus();
        return;
      }
      if (!Number.isInteger(port) || port < 1024 || port > 65535) {
        feedback.textContent = 'Port 1024 ile 65535 arasında olmalıdır.';
        portInput.focus();
        return;
      }
      if (ports.includes(port)) {
        feedback.textContent = 'Bu port başka bir sunucuya ayrılmış.';
        portInput.focus();
        return;
      }
      if (mode === 'command' && !command.value.trim()) {
        feedback.textContent = 'Başlatma komutunu yazın.';
        command.focus();
        return;
      }
      if (launching || choosing || launch.disabled) return;
      if (mode === 'python' && pyKind.value === 'script' && !script) {
        feedback.textContent = 'Çalıştıracağınız Python sunucu dosyasını seçin.';
        scriptPick.focus();
        return;
      }
      launching = true;
      syncButton();
      try {
        const spec = { mode, folder: root.key, port };
        if (mode === 'python') {
          spec.pythonKey = python.state.current.key;
          spec.scriptKey = pyKind.value === 'script' ? script.key : null;
        } else if (mode === 'command') {
          spec.shell = shell;
          spec.command = command.value.trim();
        }
        await connect(spec);
        if (body.isConnected) dismiss();
      } catch (e) {
        if (body.isConnected) feedback.textContent = e.message;
        else reportError(e);
      } finally {
        launching = false;
        syncButton();
      }
    },
    icon('play', 14),
    'Başlat'
  );
  launch.id = 'launchServer';
  const runtime = interpreterBox(python, () => {
    if (mode === 'python' && python.state.pending) feedback.textContent = '';
    syncButton();
  });
  function setMode(next) {
    if (mode === next) return;
    if (mode) portByMode[mode] = portInput.value;
    mode = next;
    const stat = next === 'site';
    for (const [pick, name] of [[py, 'python'], [site, 'site'], [custom, 'command']]) {
      pick.classList.toggle('chosen', name === mode);
      pick.setAttribute('aria-pressed', String(name === mode));
    }
    runtime.box.hidden = pyRow.hidden = mode !== 'python';
    commandBox.hidden = shellRow.hidden = mode !== 'command';
    feedback.textContent = '';
    if (mode in portByMode) portInput.value = portByMode[mode];
    else if (mode === 'python') setPort(8000);
    else if (stat) setPort(5500);
    else setPreset('vite');
    help.textContent = stat
      ? 'Seçilen klasördeki web dosyalarına yalnızca bu bilgisayardan erişilebilir. Ana sayfa için index.html kullanılır.'
      : 'Yalnızca güvendiğiniz projelerde komut çalıştırın. Dize yukarıdaki adresi izler. Sunucunuzu da 127.0.0.1 adresini ve aynı portu kullanacak şekilde yapılandırın.';
    renderScript();
  }
  form.append(
    group,
    runtime.box,
    el('div', 'folder-row', el('strong', '', 'Proje klasörü'), choose),
    el(
      'div',
      'service-options row',
      el(
        'div',
        'port-row grow',
        el('strong', '', 'Yerel adres'),
        el('div', 'port-wrap row', origin, portInput)
      ),
      shellRow,
      pyRow
    ),
    scriptRow,
    commandBox,
    help,
    feedback
  );
  body.append(
    form,
    el(
      'div',
      'modal-actions row',
      btn('action-button', '', () => dismiss(), 'İptal'),
      launch
    )
  );
  setMode('python');
  return modal('server-modal', body, root ? portInput : choose, heading).finally(runtime.release);
}
