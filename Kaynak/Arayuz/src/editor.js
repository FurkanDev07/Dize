import * as monaco from 'monaco-editor';
import { language as tsRules } from 'monaco-editor/languages/definitions/typescript/typescript';
import { ancestors } from './io.js';
import { icon, el } from './ui.js';
export { monaco };
const defaults = {
  theme: 'dark',
  sampleAtStart: true,
  font: innerWidth < 540 ? 13 : 15,
  tab: 2,
  spaces: true,
  wrap: innerWidth < 540,
  minimap: true,
  numbers: true,
  guides: true,
  folding: true,
  colors: true,
  whitespace: false,
  suggest: true,
  outline: true,
  width: 246,
  bottom: 224,
};
export const config = { ...defaults };
try {
  const old = JSON.parse(localStorage.getItem('dize.v1.preferences') || '{}');
  for (const k in defaults) if (typeof old[k] === typeof defaults[k]) config[k] = old[k];
  if (!['dark', 'light'].includes(config.theme)) config.theme = 'dark';
  for (const [key, min, max] of [
    ['width', 188, 580],
    ['bottom', 96, 650],
    ['font', 10, 32],
    ['tab', 1, 8],
  ]) {
    if (!Number.isInteger(config[key]) || config[key] > max || config[key] < min) config[key] = defaults[key];
  }
} catch {
  /* Başka bir sayfaya gömülü önizlemede tarayıcı depolaması kapalı olabilir. */
}
export function persist() {
  try {
    localStorage.setItem('dize.v1.preferences', JSON.stringify(config));
  } catch {}
}
export function resetConfig() {
  Object.assign(config, defaults);
}
const E = monaco.editor;
// JS ve TS, Monaco'nun aynı Monarch kural listesini paylaşır. Çalıştırmadan renklendir.
tsRules.tokenizer.common.unshift(
  [
    /[a-zA-Z_ğüşöçıİĞÜŞÖÇ$][\w$ğüşöçıİĞÜŞÖÇ]*(?=\s*\()/,
    { cases: { '@keywords': 'keyword', '@default': 'function' } },
  ],
  [
    /[a-zA-Z_ğüşöçıİĞÜŞÖÇ$][\w$ğüşöçıİĞÜŞÖÇ]*(?=\s*:)/,
    { cases: { '@keywords': 'keyword', '@default': 'property' } },
  ],
  [/[a-z_$ğüşöçıİĞÜŞÖÇ][\w$ğüşöçıİĞÜŞÖÇ]*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }]
);
function defineTheme(name, dark) {
  const text = dark ? '#dce0d7' : '#30372d',
    bg = dark ? '#191919' : '#fdfffb',
    gutter = dark ? '#848b7c' : '#73806a',
    current = dark ? '#252723' : '#eff5ea',
    border = dark ? '#40413e' : '#d0d9c9',
    panel = dark ? '#252525' : '#FFFFFF',
    accent = dark ? '#8cd24e' : '#3b7019',
    dim = dark ? '#b1b6aa' : '#596450',
    select = dark ? '#64933987' : '#8cd24e5a',
    lavender = dark ? '#C59BFF' : '#8A2DB3',
    aqua = dark ? '#75CEEA' : '#08789E',
    gold = dark ? '#ffc58c' : '#B36616',
    green = dark ? '#b3e589' : '#14704E',
    blue = dark ? '#82B7FF' : '#154EC1',
    pink = dark ? '#FF89AB' : '#BA346F',
    red = dark ? '#FF788C' : '#D22F49',
    guide = dark ? '#30332e' : '#e0e7dc';
  const rules = [
    ['', text],
    ['source', text],
    ['comment', dark ? '#97a18b' : '#607453', 'italic'],
    ['comment.doc', dark ? '#a5ae99' : '#5b6d51', 'italic'],
    ['keyword', accent],
    ['keyword.control', pink],
    ['keyword.json', aqua],
    ['predefined', aqua],
    ['operator', pink],
    ['function', blue],
    ['property', aqua],
    ['identifier', text],
    ['variable', aqua],
    ['tag', pink],
    ['tag.id', blue],
    ['tag.class', gold],
    ['type', gold],
    ['type.identifier', gold],
    ['string', green],
    ['string.key.json', aqua],
    ['string.value.json', green],
    ['string.escape', gold],
    ['string.invalid', red],
    ['number', gold],
    ['constant', gold],
    ['regexp', gold],
    ['delimiter', dark ? '#c9ccc4' : '#58664f'],
    ['attribute.name', aqua],
    ['attribute.value', green],
    ['attribute.value.number', gold],
    ['attribute.value.unit', pink],
    ['metatag', dim],
    ['key', lavender],
    ['annotation', aqua],
    ['invalid', red],
    ['markup.heading', accent, 'bold'],
    ['markup.inline.raw', gold],
  ];
  E.defineTheme('dize-' + name, {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: rules.map(([token, color, fontStyle]) => ({
      token,
      foreground: color.slice(1),
      ...(fontStyle ? { fontStyle } : {}),
    })),
    colors: {
      'editor.background': bg,
      'editor.foreground': text,
      'editorCursor.foreground': accent,
      'editorCursor.background': bg,
      'editor.selectionBackground': select,
      'editor.inactiveSelectionBackground': dark ? '#47652f91' : '#daecccac',
      'editor.selectionHighlightBackground': dark ? '#5177397a' : '#b3da816c',
      'editor.wordHighlightBackground': dark ? '#4861339a' : '#c4e5a582',
      'editor.wordHighlightStrongBackground': dark ? '#709f477a' : '#b6dc8d77',
      'editor.lineHighlightBackground': current,
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': gutter,
      'editorLineNumber.activeForeground': accent,
      'editorGutter.background': bg,
      'editorGutter.foldingControlForeground': dim,
      'editorWhitespace.foreground': dark ? '#44493f' : '#c1ccb9',
      'editorIndentGuide.background1': guide,
      'editorIndentGuide.activeBackground1': dark ? '#575e50' : '#a4af9a',
      'editorBracketHighlight.foreground1': gold,
      'editorBracketHighlight.foreground2': lavender,
      'editorBracketHighlight.foreground3': aqua,
      'editorBracketHighlight.foreground4': pink,
      'editorBracketHighlight.foreground5': green,
      'editorBracketHighlight.foreground6': blue,
      'editorBracketMatch.border': dark ? '#818b78' : '#9caf90',
      'editorBracketMatch.background': dark ? '#34472d' : '#d5eac9',
      'editor.findMatchBackground': dark ? '#9D6D2DAB' : '#FFD585',
      'editor.findMatchHighlightBackground': dark ? '#C7913D54' : '#FFDC9D92',
      'editor.findMatchBorder': gold,
      'editorOverviewRuler.border': '#00000000',
      'editorOverviewRuler.background': '#00000000',
      'editorWidget.background': panel,
      'editorWidget.border': border,
      'editorWidget.foreground': text,
      'editorSuggestWidget.background': panel,
      'editorSuggestWidget.border': border,
      'editorSuggestWidget.foreground': text,
      'editorSuggestWidget.selectedBackground': dark ? '#304828' : '#dbefca',
      'editorHoverWidget.background': panel,
      'editorHoverWidget.border': border,
      'editorHoverWidget.foreground': text,
      'editorError.foreground': red,
      'editorWarning.foreground': gold,
      'editorInfo.foreground': aqua,
      'editorLink.activeForeground': blue,
      'editorStickyScroll.background': bg,
      'editorStickyScrollHover.background': current,
      'minimap.background': bg,
      'minimapSlider.background': '#969e8f12',
      'minimapSlider.hoverBackground': '#969e8f24',
      'minimapSlider.activeBackground': '#969e8f32',
      'scrollbar.shadow': '#00000000',
      'scrollbarSlider.background': '#969e8f37',
      'scrollbarSlider.hoverBackground': '#969e8f6b',
      'scrollbarSlider.activeBackground': '#969e8f88',
      'menu.background': panel,
      'menu.foreground': text,
      'menu.separatorBackground': border,
      'menu.selectionBackground': dark ? '#283721' : '#e2f1d3',
      'menu.selectionForeground': text,
      focusBorder: accent,
      foreground: text,
      contrastBorder: '#00000000',
      descriptionForeground: dim,
      'widget.shadow': '#06070C55',
      'input.background': bg,
      'input.foreground': text,
      'input.placeholderForeground': dim,
      'input.border': border,
      'inputOption.activeBackground': select,
      'inputOption.activeBorder': accent,
      'inputOption.activeForeground': text,
      'list.highlightForeground': accent,
      'list.focusForeground': text,
      'list.focusBackground': current,
      'list.hoverBackground': current,
      'list.activeSelectionBackground': select,
      'quickInput.background': panel,
      'quickInput.foreground': text,
      'quickInputList.focusBackground': select,
      'diffEditor.insertedTextBackground': dark ? '#2895684A' : '#2CA6773C',
      'diffEditor.removedTextBackground': dark ? '#F3618542' : '#EC527036',
    },
  });
}
export function initMonaco() {
  defineTheme('dark', true);
  defineTheme('light', false);
  E.setTheme('dize-' + config.theme);
  const ts = monaco.typescript;
  for (const ls of [ts.javascriptDefaults, ts.typescriptDefaults]) {
    ls.setCompilerOptions({
      ...ls.getCompilerOptions(),
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
      allowNonTsExtensions: true,
      allowJs: true,
      allowSyntheticDefaultImports: true,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
      noEmit: true,
    });
    ls.setEagerModelSync(true);
  }
  monaco.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: true,
    enableSchemaRequest: false,
  });
  // Sayfa içindeki bağlantılar hiçbir zaman sistem tarayıcısına otomatik gönderilmez.
  E.registerLinkOpener({ open: () => true });
}
export function options(width = 900) {
  const f = config.font,
    compact = width < 620,
    slim = width < 425;
  return {
    fontFamily: '"JetBrains Mono", Consolas, monospace',
    fontWeight: '400',
    fontSize: f,
    lineHeight: Math.round(f * 1.63),
    fontLigatures: true,
    letterSpacing: 0,
    fontVariations: true,
    minimap: {
      enabled: config.minimap && width > 710,
      side: 'right',
      scale: 2,
      maxColumn: 76,
      size: 'proportional',
      renderCharacters: false,
      showSlider: 'mouseover',
      autohide: false,
    },
    lineNumbers: config.numbers ? 'on' : 'off',
    lineNumbersMinChars: slim ? 2 : 3,
    lineDecorationsWidth: slim ? 6 : 12,
    glyphMargin: false,
    folding: config.folding && !slim,
    showFoldingControls: 'mouseover',
    foldingHighlight: true,
    wordWrap: config.wrap ? 'on' : 'off',
    wrappingIndent: 'same',
    padding: { top: 11, bottom: 24 },
    guides: { indentation: config.guides, highlightActiveIndentation: true, bracketPairs: false },
    bracketPairColorization: { enabled: true },
    smoothScrolling: true,
    cursorBlinking: 'smooth',
    cursorSmoothCaretAnimation: 'explicit',
    renderLineHighlight: 'all',
    renderLineHighlightOnlyWhenFocus: false,
    renderWhitespace: config.whitespace ? 'all' : 'selection',
    renderControlCharacters: true,
    scrollBeyondLastLine: false,
    scrollBeyondLastColumn: 3,
    scrollbar: {
      useShadows: false,
      verticalScrollbarSize: compact ? 9 : 12,
      horizontalScrollbarSize: 10,
      verticalSliderSize: 8,
      horizontalSliderSize: 7,
      alwaysConsumeMouseWheel: true,
    },
    overviewRulerBorder: false,
    overviewRulerLanes: 2,
    hideCursorInOverviewRuler: true,
    stickyScroll: { enabled: false },
    quickSuggestions: config.suggest ? { other: 'on', comments: 'off', strings: 'off' } : false,
    suggestOnTriggerCharacters: config.suggest,
    suggestFontSize: Math.max(12, f - 1),
    parameterHints: { enabled: config.suggest },
    wordBasedSuggestions: config.suggest ? 'currentDocument' : 'off',
    colorDecorators: config.colors,
    defaultColorDecorators: 'auto',
    colorDecoratorsActivatedOn: 'clickAndHover',
    unusualLineTerminators: 'off',
    links: false,
    dropIntoEditor: { enabled: false },
    pasteAs: { enabled: false },
    contextmenu: true,
    unicodeHighlight: { ambiguousCharacters: true, allowedLocales: { _os: true, _vscode: true, tr: true } },
    automaticLayout: true,
    fixedOverflowWidgets: true,
    automaticHighContrast: false,
    formatOnPaste: false,
    mouseWheelZoom: false,
    find: {
      addExtraSpaceOnTop: false,
      seedSearchStringFromSelection: 'selection',
      autoFindInSelection: 'never',
    },
    ariaLabel: 'Metin düzenleyici',
  };
}
export const languages = [...new Map(monaco.languages.getLanguages().map(x => [x.id, x])).values()]
  .map(x => ({ ...x, label: x.id === 'plaintext' ? 'Düz metin' : x.aliases?.[0] || x.id }))
  .sort((a, b) => a.label.localeCompare(b.label, 'tr'));
export function languageLabel(id) {
  return languages.find(x => x.id === id)?.label || id;
}
const overrides = {
  js: 'javascript',
  ts: 'typescript',
  cs: 'csharp',
  html: 'html',
  css: 'css',
  py: 'python',
  json: 'json',
  jsonc: 'json',
  jsonl: 'plaintext',
  md: 'markdown',
  txt: 'plaintext',
  svg: 'xml',
  yml: 'yaml',
  m: 'objective-c',
  h: 'cpp',
  hpp: 'cpp',
  cpp: 'cpp',
  c: 'c',
  sql: 'sql',
  rs: 'rust',
  sh: 'shell',
  env: 'ini',
  log: 'plaintext',
};
export function detectLanguage(name, text = '') {
  const file = name.toLowerCase(),
    suffix = file.split('.').pop();
  if (Object.hasOwn(overrides, suffix)) return overrides[suffix];
  const lang = languages.find(
    l => l.filenames?.some(n => n.toLowerCase() === file) || l.extensions?.includes('.' + suffix)
  );
  if (lang) return lang.id;
  const first = text.slice(0, 180);
  if (/^#!.*\bpython/.test(first)) return 'python';
  if (/^#!.*\bnode/.test(first)) return 'javascript';
  if (/^#!.*\b(bash|zsh|sh)/.test(first)) return 'shell';
  return 'plaintext';
}
export function makeModel(ref, text, lang) {
  const parts = ancestors(ref);
  let uri = monaco.Uri.from({
    scheme: 'file',
    path:
      `/dize/${parts[0].key}/` +
      parts
        .slice(parts.length > 1 ? 1 : 0)
        .map(x => x.name)
        .join('/'),
  });
  if (E.getModel(uri)) uri = uri.with({ path: `/dize/${ref.key}-${Date.now()}/${ref.name}` });
  const model = E.createModel(text, lang, uri);
  model.updateOptions({ tabSize: config.tab, insertSpaces: config.spaces });
  if (text.length) model.detectIndentation(config.spaces, config.tab);
  return model;
}
// Hafif, çevrimdışı ana hat: satır başlarındaki bildirimleri ve başlıkları listeler.
export function symbolsFor(model) {
  const lang = model.getLanguageId(),
    symbols = [];
  const code = [
    'javascript',
    'typescript',
    'java',
    'csharp',
    'cpp',
    'c',
    'kotlin',
    'dart',
    'swift',
    'php',
    'rust',
    'go',
    'lua',
    'ruby',
    'python',
    'shell',
    'powershell',
  ].includes(lang);
  const max = Math.min(16000, model.getLineCount());
  for (let i = 1; i <= max && symbols.length < 300; i++) {
    if (model.getLineLength(i) > 2000) continue;
    let s = model.getLineContent(i),
      t = s.trim(),
      m,
      kind,
      name;
    if (!t || t.startsWith('//') || t.startsWith('/*')) continue;
    if (code) {
      if (
        (m = t.match(
          /^(?:(?:default|export|pub|static|private|public|protected|abstract|internal|async|sealed|open|final|consteval|extern|inline|override)\s+)*(class|interface|enum|struct|type|function\*?|fn|func|def|fun)\s+(?:\([^)]*\)\s+)?([\w\p{L}$]+)/u
        ))
      ) {
        name = m[2];
        kind = ['class', 'interface', 'enum', 'struct', 'type'].includes(m[1]) ? 'class' : 'fn';
      } else if (
        !/^\s/.test(s) &&
        (m = t.match(/^(?:export\s+)?(?:const|let|var|val|local)\s+([\w\p{L}$]+)/u))
      ) {
        name = m[1];
        kind = t.includes('=>') ? 'fn' : 'var';
      } else if (
        ['java', 'csharp', 'cpp', 'c', 'javascript', 'typescript', 'dart'].includes(lang) &&
        (m = t.match(/^(?:(?:[\w.<>\[\]]+)\s+){0,6}([a-zA-Z_$][\w$]*)\s*\([^;()]*\)\s*\{?\s*$/)) &&
        !/^(if|for|while|switch|catch|do|return|else|throw)\b/.test(t)
      ) {
        name = m[1];
        kind = 'fn';
      }
    } else if (['css', 'scss', 'less'].includes(lang) && t.endsWith('{')) {
      name = t.slice(0, -1).trim();
      kind = 'style';
    } else if (
      ['html', 'xml'].includes(lang) &&
      (m = t.match(
        /^<(main|section|article|header|footer|nav|body|head|title|div|form|h[1-6]|svg)\b([^>]*)>/i
      ))
    ) {
      name = m[1] + (m[2].match(/id=["']([^"']+)/)?.[1] ? '#' + m[2].match(/id=["']([^"']+)/)[1] : '');
      kind = 'tag';
    } else if (['markdown', 'mdx'].includes(lang) && (m = t.match(/^#{1,6}\s+(.+)/))) {
      name = m[1];
      kind = 'title';
    } else if (lang === 'json' && (m = t.match(/^"([^"]+)"\s*:/))) {
      name = m[1];
      kind = 'var';
    } else if (lang === 'yaml' && (m = t.match(/^([\w\p{L}-]+)\s*:/u))) {
      name = m[1];
      kind = 'var';
    } else if (lang === 'ini' && (m = t.match(/^\[(.+)\]/))) {
      name = m[1];
      kind = 'title';
    } else if (lang === 'plaintext' && /^(?:#{1,6}\s|\[.{1,50}\]$)/.test(t)) {
      name = t;
      kind = 'title';
    }
    if (name)
      symbols.push({ name: name.slice(0, 130), kind, line: i, col: Math.max(1, s.indexOf(name) + 1) });
  }
  return symbols;
}
export function symbolIcon(x) {
  if (x.kind === 'fn') return el('span', 'fn-icon', 'ƒ');
  const [g, c] = (
    {
      class: 'box orange',
      var: 'diamond blue',
      tag: 'code-xml coral',
      style: 'hash cyan',
      title: 'type mint',
    }[x.kind] || 'braces violet'
  ).split(' ');
  return icon(g, 15, c);
}
