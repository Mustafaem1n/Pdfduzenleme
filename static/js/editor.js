import { $, $$, h, icon, busy, download, toast, dropzone, loadPdf, readAsDataURL, readBytes, lib, stem } from './util.js';
import { pageItems, groupLines, sampleColors } from './text.js';
import { geom, embedFont, openDoc, hexColor, safeText, pdfResult } from './ops.js';

// Önizlemede, PDF'e gömülecek yazı tiplerinin aynısı kullanılır (Liberation = Arial/Times/Courier ölçüleri)
const FAMILIES = {
  sans: 'PDFSans, Arial, Helvetica, sans-serif',
  serif: 'PDFSerif, "Times New Roman", Times, serif',
  mono: 'PDFMono, "Courier New", Courier, monospace',
};
// Satır yüksekliği 1.2 iken kutu üstünden taban çizgisine oran
const BASE = { sans: 0.947, serif: 0.938, mono: 0.866 };

const TOOLDEFS = [
  { id: 'select', icon: 'select', label: 'Seç / Taşı', key: 'v' },
  { id: 'edittext', icon: 'textEdit', label: 'Metni Düzenle', key: 'e' },
  { id: 'addtext', icon: 'textAdd', label: 'Metin Ekle', key: 't' },
  { id: 'whiteout', icon: 'whiteout', label: 'Beyaz Silgi', key: 'w' },
  { id: 'highlight', icon: 'highlight', label: 'Fosforlu Kalem', key: 'h' },
  { id: 'pen', icon: 'pen', label: 'Kalem', key: 'p' },
  { id: 'line', icon: 'line', label: 'Çizgi', key: 'l' },
  { id: 'rect', icon: 'rect', label: 'Dikdörtgen', key: 'r' },
  { id: 'ellipse', icon: 'ellipse', label: 'Elips', key: 'o' },
  { id: 'eraser', icon: 'eraser', label: 'Silgi', key: 'x' },
  { id: 'sign', icon: 'sign', label: 'İmza', key: 's' },
  { id: 'image', icon: 'image', label: 'Görsel Ekle', key: 'i' },
];

const PALETTES = {
  highlight: ['#ffeb3b', '#7ee787', '#ff8ad8', '#79c0ff', '#ffa657', '#d2a8ff'],
  ink: ['#111111', '#e5484d', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#ffffff'],
};

const DEFAULT_SETTINGS = {
  text: { family: 'sans', size: 14, bold: false, italic: false, color: '#111111' },
  highlight: { color: '#ffeb3b', width: 16, opacity: 0.4 },
  pen: { color: '#e5484d', width: 3, opacity: 1 },
  shape: { color: '#2563eb', width: 2, opacity: 1 },
};

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('pdfed.settings') || '{}');
    return Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([k, v]) => [k, { ...v, ...(s[k] || {}) }]));
  } catch { return structuredClone(DEFAULT_SETTINGS); }
}
function saveSettings() { try { localStorage.setItem('pdfed.settings', JSON.stringify(settings)); } catch {} }
function loadSignatures() { try { return JSON.parse(localStorage.getItem('pdfed.signatures') || '[]'); } catch { return []; } }
function saveSignatures(list) { try { localStorage.setItem('pdfed.signatures', JSON.stringify(list.slice(0, 8))); } catch {} }

const settings = loadSettings();

// Editör durumu modül seviyesinde tutulur: başka araca geçip dönünce belge kaybolmaz
const S = {
  file: null, name: '', pdf: null, pages: [], zoom: 1, tool: 'select',
  sel: null, editing: null, undo: [], redo: [], dirty: false, placing: null, nextId: 1,
};

let root, pagesEl, bodyEl, optsEl, observer, drag = null;
const COARSE = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
// Kaydırmaya izin veren araçlar: tek parmakla sayfa kaydırılır, dokunma seçer
const PAN_TOOLS = new Set(['select', 'edittext', 'addtext', 'sign', 'image']);

const kindOf = (o) => (o.type === 'text' ? 'text' : o.type === 'highlight' ? 'highlight' : o.type === 'pen' ? 'pen' : ['line', 'rect', 'ellipse'].includes(o.type) ? 'shape' : null);
const toolKind = (t) => ({ addtext: 'text', edittext: 'text', highlight: 'highlight', pen: 'pen', line: 'shape', rect: 'shape', ellipse: 'shape' }[t] || null);

// ================================================================== montaj
export function mountEditor(main, handoff) {
  root = h('div', { class: 'editor' });
  main.append(root);

  const onKey = (e) => keydown(e);
  const onUnload = (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } };
  document.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onUnload);

  if (handoff.file) {
    const f = handoff.file;
    handoff.file = null;
    buildShell();
    openFile(f);
  } else if (S.pdf) {
    buildShell();
    buildPages();
  } else {
    buildEmpty();
  }

  return () => {
    finishEdit();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
    observer && observer.disconnect();
  };
}

function buildEmpty() {
  root.innerHTML = '';
  root.append(h('div', { class: 'tool' },
    h('header', { class: 'tool-head' },
      h('div', { class: 'tool-icon', html: icon('edit', 26) }),
      h('div', {}, h('h1', {}, 'PDF Düzenle'), h('p', {}, 'Mevcut yazıları değiştir veya sil, yeni metin ekle, beyaz silgiyle kapat, fosforlu kalemle işaretle, çiz ve imzala.'))),
    dropzone({ accept: '.pdf,application/pdf', title: 'Düzenlemek istediğiniz PDF’i bırakın', onFiles: ([f]) => { buildShell(); openFile(f); } }),
    h('div', { class: 'feature-list' },
      ...[
        ['textEdit', 'Metni düzenle', 'Yazının üzerine tıkla, değiştir ya da sil.'],
        ['whiteout', 'Beyaz silgi', 'İstediğin alanı beyazla kapat.'],
        ['highlight', 'Fosforlu kalem', 'Renkli, yarı saydam işaretleme.'],
        ['pen', 'Çizim', 'Kalem, çizgi, dikdörtgen, elips.'],
        ['sign', 'İmza', 'İmzanı çiz, kaydet, istediğin yere koy.'],
        ['undo', 'Geri al', 'Ctrl/⌘+Z ile her adımı geri al.'],
      ].map(([i, t, d]) => h('div', { class: 'feature' }, h('span', { html: icon(i, 20) }), h('div', {}, h('b', {}, t), h('div', { class: 'muted' }, d)))))));
}

function buildShell() {
  root.innerHTML = '';
  const fileInput = h('input', { type: 'file', accept: '.pdf,application/pdf', hidden: true });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) confirmDiscard() && openFile(fileInput.files[0]); fileInput.value = ''; });

  const tb = h('div', { class: 'ed-toolbar' },
    h('button', { class: 'btn ghost', title: 'Başka PDF aç', onclick: () => fileInput.click(), html: icon('folder', 18) + '<span class="hide-sm">Aç</span>' }),
    h('span', { class: 'ed-name', id: 'ed-name' }, S.name || ''),
    fileInput,
    h('div', { class: 'ed-tools', id: 'ed-tools' },
      ...TOOLDEFS.map((t) => h('button', {
        class: 'tool-btn', 'data-tool': t.id, title: `${t.label}${t.key ? ` (${t.key.toUpperCase()})` : ''}`,
        onclick: () => setTool(t.id), html: icon(t.icon, 20) + `<span>${t.label}</span>`,
      }))),
    h('div', { class: 'ed-right' },
      h('button', { class: 'icon-btn', id: 'btn-undo', title: 'Geri al (⌘/Ctrl+Z)', onclick: undo, html: icon('undo', 18) }),
      h('button', { class: 'icon-btn', id: 'btn-redo', title: 'Yinele (⌘/Ctrl+Shift+Z)', onclick: redo, html: icon('redo', 18) }),
      h('span', { class: 'sep' }),
      h('button', { class: 'icon-btn', title: 'Uzaklaştır', onclick: () => setZoom(S.zoom / 1.2), html: icon('zoomOut', 18) }),
      h('button', { class: 'zoom-label', id: 'zoom-label', title: 'Sayfa genişliğine sığdır', onclick: () => setZoom(fitZoom()) }, '100%'),
      h('button', { class: 'icon-btn', title: 'Yakınlaştır', onclick: () => setZoom(S.zoom * 1.2), html: icon('zoomIn', 18) }),
      h('button', { class: 'btn primary', onclick: save, html: icon('save', 18) + '<span>Kaydet</span>' })));

  optsEl = h('div', { class: 'ed-options' });
  pagesEl = h('div', { class: 'ed-pages' });
  bodyEl = h('div', { class: 'ed-body' }, pagesEl);
  bodyEl.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setZoom(S.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  bodyEl.addEventListener('pointerdown', (e) => { if (e.target === bodyEl || e.target === pagesEl) { finishEdit(); select(null); } });
  setupTouchGestures();

  root.append(tb, optsEl, bodyEl);
  setTool(S.tool, true);
}

function confirmDiscard() {
  return !S.dirty || confirm('Kaydedilmemiş değişiklikler kaybolacak. Devam edilsin mi?');
}

// ================================================================== dosya açma
async function openFile(file) {
  let bytes;
  busy(true, 'PDF açılıyor…');
  try {
    bytes = await readBytes(file);
    const pdf = await loadPdf(bytes);
    const pages = [];
    for (let i = 0; i < pdf.numPages; i++) {
      const pg = await pdf.getPage(i + 1);
      const vp = pg.getViewport({ scale: 1 });
      pages.push({ w: vp.width, h: vp.height, lines: [], linesLoaded: false, objs: [] });
    }
    Object.assign(S, { file, name: file.name, pdf, pages, sel: null, editing: null, undo: [], redo: [], dirty: false, placing: null });
    $('#ed-name').textContent = file.name;
    S.zoom = fitZoom();
    buildPages();
  } catch (e) {
    if (e && e.name === 'PasswordException') toast('Bu PDF şifreli. Önce “Şifre Kaldır” aracını kullanın.', 'error');
    else toast('PDF açılamadı: ' + ((e && e.message) || e), 'error');
    if (!S.pdf) buildEmpty();
  } finally {
    busy(false);
  }
}

/** Sayfanın metin satırlarını (düzenleme için) ilk görüntülendiğinde okur */
async function loadLines(p) {
  if (p.linesLoaded || p.linesLoading) return;
  p.linesLoading = true;
  try {
    const page = await S.pdf.getPage(p.index + 1);
    const { items } = await pageItems(page);
    p.lines = groupLines(items).map(({ items: _i, css: _c, ...l }) => l);
  } catch (e) {
    console.error(e);
    p.lines = [];
  }
  p.linesLoaded = true;
  p.linesLoading = false;
  if (S.tool === 'edittext' && p.layer) { renderObjs(p); renderOptions(); }
}

function fitZoom() {
  if (!S.pages.length || !bodyEl) return 1;
  const maxW = Math.max(...S.pages.map((p) => p.w));
  const cw = bodyEl.clientWidth || 900;
  const avail = cw - (cw < 640 ? 16 : 48);
  return Math.max(0.3, Math.min(1.4, avail / maxW));
}

function buildPages() {
  observer && observer.disconnect();
  pagesEl.innerHTML = '';
  observer = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const p = S.pages[+en.target.dataset.page];
      p.visible = en.isIntersecting;
      if (en.isIntersecting) renderCanvas(p);
    }
  }, { root: bodyEl, rootMargin: '600px 0px' });

  S.pages.forEach((p, i) => {
    p.index = i;
    p.canvas = h('canvas', { class: 'pdf-canvas' });
    p.layer = h('div', { class: 'layer' });
    p.el = h('div', { class: 'page', 'data-page': i }, p.canvas, p.layer);
    p.rendered = 0;
    pagesEl.append(p.el, h('div', { class: 'page-label' }, `${i + 1} / ${S.pages.length}`));
    p.layer.addEventListener('pointerdown', (e) => pointerDown(e, p));
    // Tarayıcının varsayılan odak değişimi, yeni açılan metin kutusunun odağını çalmasın
    p.layer.addEventListener('mousedown', (e) => { if (!e.target.closest('.tobj.editing')) e.preventDefault(); });
    p.layer.addEventListener('pointermove', (e) => pointerMove(e, p));
    p.layer.addEventListener('pointerup', (e) => pointerUp(e, p));
    p.layer.addEventListener('pointercancel', (e) => pointerUp(e, p));
    p.layer.addEventListener('pointerleave', () => { if (!drag) hoverLine(p, -1); });
    p.layer.addEventListener('dblclick', (e) => dblClick(e, p));
    observer.observe(p.el);
  });
  applyZoom();
  renderAll();
  updateUndoButtons();
}

// ================================================================== yakınlaştırma & çizim
function setZoom(z) {
  finishEdit();
  z = Math.max(0.25, Math.min(4, z));
  const center = bodyEl.scrollTop + bodyEl.clientHeight / 2;
  const ratio = center / Math.max(1, pagesEl.scrollHeight);
  S.zoom = z;
  applyZoom();
  bodyEl.scrollTop = ratio * pagesEl.scrollHeight - bodyEl.clientHeight / 2;
}

function applyZoom() {
  $('#zoom-label').textContent = Math.round(S.zoom * 100) + '%';
  for (const p of S.pages) {
    p.el.style.width = p.w * S.zoom + 'px';
    p.el.style.height = p.h * S.zoom + 'px';
    p.layer.style.width = p.w + 'px';
    p.layer.style.height = p.h + 'px';
    p.layer.style.transform = `scale(${S.zoom})`;
    if (p.visible) renderCanvas(p);
  }
}

async function renderCanvas(p) {
  const z = S.zoom;
  if (p.rendered === z || p.rendering === z) return;
  p.rendering = z;
  try {
    const page = await S.pdf.getPage(p.index + 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale: z * dpr });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    if (p.task) p.task.cancel();
    p.task = page.render({ canvasContext: c.getContext('2d'), viewport: vp });
    await p.task.promise;
    if (S.zoom !== z) return;
    c.className = 'pdf-canvas';
    p.canvas.replaceWith(c);
    p.canvas = c;
    p.rendered = z;
    loadLines(p);
  } catch (e) {
    if (e && e.name !== 'RenderingCancelledException') console.error(e);
  } finally {
    if (p.rendering === z) p.rendering = 0;
  }
}

// ================================================================== nesne çizimi
function renderAll() { S.pages.forEach(renderObjs); renderOptions(); }

const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function applyTextStyle(el, o) {
  Object.assign(el.style, {
    left: o.x + 'px', top: o.y + 'px', fontSize: o.size + 'px', fontFamily: FAMILIES[o.family] || FAMILIES.sans,
    fontWeight: o.bold ? '700' : '400', fontStyle: o.italic ? 'italic' : 'normal', color: o.color,
  });
}

function objEl(o, p) {
  const [x0, y0, x1, y1] = o.rect || [];
  switch (o.type) {
    case 'text': {
      const el = h('div', { class: 'tobj', 'data-id': o.id });
      applyTextStyle(el, o);
      el.textContent = o.text;
      return el;
    }
    case 'whiteout':
      return h('div', { class: 'wobj', style: { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px', background: o.color || '#fff' } });
    case 'image':
      return h('img', { class: 'iobj', src: o.src, draggable: false, style: { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' } });
    default: {
      const s = svg('svg', { class: 'sobj', width: p.w, height: p.h, viewBox: `0 0 ${p.w} ${p.h}` });
      const common = { fill: 'none', stroke: o.color, 'stroke-width': o.width, 'stroke-opacity': o.opacity ?? 1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      if (o.type === 'rect') s.append(svg('rect', { ...common, x: x0, y: y0, width: x1 - x0, height: y1 - y0 }));
      else if (o.type === 'ellipse') s.append(svg('ellipse', { ...common, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 }));
      else s.append(svg('polyline', { ...common, points: (o.points.length === 1 ? [o.points[0], o.points[0]] : o.points).map((q) => q.join(',')).join(' ') }));
      return s;
    }
  }
}

function renderObjs(p) {
  const L = p.layer;
  L.innerHTML = '';
  // Düzenlenen/silinen orijinal satırların önizlemede gizlenmesi
  for (const o of p.objs) {
    if (o.type === 'text' && o.replaces) {
      const [x0, y0, x1, y1] = o.replaces;
      L.append(h('div', { class: 'mask' + (o.text.trim() ? '' : ' deleted'), style: { left: x0 - 1 + 'px', top: y0 + 'px', width: x1 - x0 + 2 + 'px', height: y1 - y0 + 'px', background: o.bg || '#fff' } }));
    }
  }
  if (S.tool === 'edittext') {
    const replaced = new Set(p.objs.filter((o) => o.lineIdx != null).map((o) => o.lineIdx));
    p.lines.forEach((l, i) => {
      if (replaced.has(i)) return;
      const [x0, y0, x1, y1] = l.bbox;
      L.append(h('div', { class: 'linebox', 'data-line': i, style: { left: x0 - 2 + 'px', top: y0 - 1 + 'px', width: x1 - x0 + 4 + 'px', height: y1 - y0 + 2 + 'px' } }));
    });
  }
  for (const o of p.objs) L.append(objEl(o, p));
  // metin kutularının boyutunu ölç (seçim & isabet testi için)
  for (const el of $$('.tobj', L)) {
    const o = p.objs.find((q) => q.id === +el.dataset.id);
    if (o) { o._w = el.offsetWidth; o._h = el.offsetHeight; }
  }
  if (S.editing && S.editing.p === p) {
    const el = L.querySelector(`.tobj[data-id="${S.editing.id}"]`);
    if (el) activateEditable(el, p);
  }
  drawSelection(p);
}

function bbox(o) {
  switch (o.type) {
    case 'text': {
      const b = [o.x, o.y, o.x + Math.max(o._w || 0, 4), o.y + Math.max(o._h || o.size * 1.2, 4)];
      if (o.replaces) return [Math.min(b[0], o.replaces[0]), Math.min(b[1], o.replaces[1]), Math.max(b[2], o.replaces[2]), Math.max(b[3], o.replaces[3])];
      return b;
    }
    case 'whiteout': case 'image': case 'rect': case 'ellipse': return o.rect;
    default: {
      const xs = o.points.map((q) => q[0]), ys = o.points.map((q) => q[1]), w = o.width / 2;
      return [Math.min(...xs) - w, Math.min(...ys) - w, Math.max(...xs) + w, Math.max(...ys) + w];
    }
  }
}

function drawSelection(p) {
  $$('.selbox', p.layer).forEach((e) => e.remove());
  if (!S.sel || S.sel.p !== p) return;
  const o = p.objs.find((q) => q.id === S.sel.id);
  if (!o) return;
  const [x0, y0, x1, y1] = bbox(o);
  const pad = 3 / S.zoom;
  const editingThis = S.editing && S.editing.id === o.id;
  const box = h('div', { class: 'selbox' + (editingThis ? '' : ' grab'), style: { left: x0 - pad + 'px', top: y0 - pad + 'px', width: x1 - x0 + 2 * pad + 'px', height: y1 - y0 + 2 * pad + 'px', borderWidth: 1.5 / S.zoom + 'px' } });
  if (['image', 'whiteout', 'rect', 'ellipse'].includes(o.type)) {
    const s = (COARSE ? 22 : 10) / S.zoom;
    box.append(h('div', { class: 'handle', 'data-handle': 'se', style: { width: s + 'px', height: s + 'px', right: -s / 2 + 'px', bottom: -s / 2 + 'px' } }));
  }
  p.layer.append(box);
}

// ================================================================== geçmiş
const snapshot = () => S.pages.map((p) => p.objs.map((o) => ({ ...o })));
function pushHistory(snap) {
  S.undo.push(snap || snapshot());
  if (S.undo.length > 150) S.undo.shift();
  S.redo = [];
  S.dirty = true;
  updateUndoButtons();
}
function restore(snap) {
  S.pages.forEach((p, i) => (p.objs = snap[i] || []));
  S.sel = null;
  renderAll();
  updateUndoButtons();
}
function undo() {
  finishEdit();
  if (!S.undo.length) return;
  S.redo.push(snapshot());
  restore(S.undo.pop());
  S.dirty = true;
}
function redo() {
  finishEdit();
  if (!S.redo.length) return;
  S.undo.push(snapshot());
  restore(S.redo.pop());
  S.dirty = true;
}
function updateUndoButtons() {
  const u = $('#btn-undo'), r = $('#btn-redo');
  if (u) u.disabled = !S.undo.length;
  if (r) r.disabled = !S.redo.length;
}

// ================================================================== araç seçimi
function setTool(id, silent) {
  finishEdit();
  if (!silent && id === 'sign') { S.tool = id; openSignaturePad(); }
  if (!silent && id === 'image') { S.tool = id; pickImage(); }
  if (id !== 'sign' && id !== 'image') S.placing = null;
  S.tool = id;
  if (!['select', 'edittext', 'addtext'].includes(id)) S.sel = null;
  else if (id !== 'select' && selectedObj() && selectedObj().type !== 'text') S.sel = null;
  if (root) {
    root.dataset.tool = id;
    root.dataset.pan = PAN_TOOLS.has(id) ? '1' : '0';
    $$('.tool-btn', root).forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
  }
  if (S.pages.length && S.pages[0].layer) renderAll(); else renderOptions();
}

function select(p, o) {
  const prev = S.sel && S.sel.p;
  S.sel = o ? { p, id: o.id } : null;
  if (prev && prev !== p) drawSelection(prev);
  if (p) drawSelection(p);
  renderOptions();
}

function selectedObj() {
  if (!S.sel) return null;
  return S.sel.p.objs.find((o) => o.id === S.sel.id) || null;
}

// ================================================================== seçenek çubuğu
function swatches(list, current, onPick) {
  const wrap = h('div', { class: 'swatches' });
  for (const c of list) {
    wrap.append(h('button', { class: 'swatch' + (c.toLowerCase() === String(current).toLowerCase() ? ' active' : ''), style: { background: c }, title: c, onclick: () => onPick(c) }));
  }
  const inp = h('input', { type: 'color', value: current, title: 'Özel renk' });
  inp.addEventListener('input', () => onPick(inp.value, true));
  wrap.append(h('label', { class: 'swatch custom', title: 'Özel renk' }, inp));
  return wrap;
}

function slider(label, value, min, max, step, fmt, onInput) {
  const out = h('span', { class: 'range-val' }, fmt(value));
  const inp = h('input', { type: 'range', min, max, step, value });
  let pushed = false;
  inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); onInput(+inp.value, pushed); pushed = true; });
  inp.addEventListener('change', () => { pushed = false; });
  return h('label', { class: 'opt' }, h('span', {}, label), inp, out);
}

/** Ayar değişikliğini varsa seçili nesneye de uygula */
function changeSetting(kind, key, value, noHistory) {
  settings[kind][key] = value;
  saveSettings();
  const o = selectedObj();
  if (o && kindOf(o) === kind) {
    if (!S.editing && !noHistory) pushHistory();
    o[key] = value;
    if (S.editing && S.editing.id === o.id) {
      const el = S.sel.p.layer.querySelector(`.tobj[data-id="${o.id}"]`);
      if (el) { applyTextStyle(el, o); o._w = el.offsetWidth; o._h = el.offsetHeight; drawSelection(S.sel.p); }
    } else {
      renderObjs(S.sel.p);
    }
    S.dirty = true;
  }
}

function renderOptions() {
  if (!optsEl) return;
  optsEl.innerHTML = '';
  const o = selectedObj();
  const kind = (o && kindOf(o)) || toolKind(S.tool);
  const add = (...els) => optsEl.append(...els);
  const hint = (t) => add(h('span', { class: 'hint' }, t));

  if (S.tool === 'edittext' && !o) {
    const loaded = S.pages.filter((p) => p.linesLoaded);
    if (loaded.length && loaded.every((p) => !p.lines.length)) hint('Bu belgede düzenlenebilir yazı bulunamadı (taranmış olabilir). Önce OCR aracını uygulayın ya da Beyaz Silgi + Metin Ekle kullanın.');
    else hint('Değiştirmek istediğiniz yazının üzerine tıklayın. Satırı tamamen silmek için tıklayıp sağdaki “Sil” düğmesine basın.');
  }
  if (S.tool === 'addtext' && !o) hint('Yazı eklemek istediğiniz yere tıklayın.');
  if (S.tool === 'select' && !o) hint('Taşımak veya silmek için bir nesneye tıklayın. Metinleri düzenlemek için çift tıklayın.');
  if (S.tool === 'whiteout') hint('Kapatmak istediğiniz alanı fareyle sürükleyerek seçin. Alan beyazla kapatılır.');
  if (COARSE && !PAN_TOOLS.has(S.tool)) hint('Kaydırmak veya yakınlaştırmak için iki parmak kullanın.');
  if (S.tool === 'eraser') hint('Silmek istediğiniz çizim, fosfor, metin veya görselin üzerine tıklayın ya da sürükleyin. Düzenlenen satırlarda orijinal yazı geri gelir.');

  if (kind === 'text') {
    const st = o && o.type === 'text' ? o : settings.text;
    const fam = h('select', {}, ...[['sans', 'Arial (Sans)'], ['serif', 'Times (Serif)'], ['mono', 'Courier (Mono)']].map(([v, l]) => h('option', { value: v, selected: st.family === v }, l)));
    fam.addEventListener('change', () => changeSetting('text', 'family', fam.value));
    const size = h('input', { type: 'number', min: 4, max: 200, step: 0.5, value: Math.round(st.size * 10) / 10, class: 'num' });
    size.addEventListener('change', () => changeSetting('text', 'size', Math.max(4, +size.value || 12)));
    const bold = h('button', { class: 'tog' + (st.bold ? ' on' : ''), title: 'Kalın', onclick: () => changeSetting('text', 'bold', !st.bold) || renderOptions() }, h('b', {}, 'B'));
    const ital = h('button', { class: 'tog' + (st.italic ? ' on' : ''), title: 'İtalik', onclick: () => changeSetting('text', 'italic', !st.italic) || renderOptions() }, h('i', {}, 'I'));
    for (const b of [bold, ital]) b.addEventListener('mousedown', (e) => e.preventDefault()); // düzenlemede odak kaybolmasın
    add(h('label', { class: 'opt' }, h('span', {}, 'Yazı tipi'), fam),
      h('label', { class: 'opt' }, h('span', {}, 'Boyut'), size),
      h('div', { class: 'opt' }, bold, ital),
      h('div', { class: 'opt' }, h('span', {}, 'Renk'), swatches(PALETTES.ink, st.color, (c, live) => { changeSetting('text', 'color', c, live && S.editing); if (!live) renderOptions(); })));
  } else if (kind === 'highlight') {
    const st = o || settings.highlight;
    add(h('div', { class: 'opt' }, h('span', {}, 'Renk'), swatches(PALETTES.highlight, st.color, (c) => { changeSetting('highlight', 'color', c); renderOptions(); })),
      slider('Kalınlık', st.width, 4, 48, 1, (v) => v + ' pt', (v, pushed) => changeSetting('highlight', 'width', v, pushed)),
      slider('Saydamlık', st.opacity, 0.1, 0.9, 0.05, (v) => Math.round(v * 100) + '%', (v, pushed) => changeSetting('highlight', 'opacity', v, pushed)));
    if (!o) hint('Düz çizgi için Shift tuşunu basılı tutun.');
  } else if (kind === 'pen' || kind === 'shape') {
    const st = o || settings[kind];
    add(h('div', { class: 'opt' }, h('span', {}, 'Renk'), swatches(PALETTES.ink, st.color, (c) => { changeSetting(kind, 'color', c); renderOptions(); })),
      slider('Kalınlık', st.width, 0.5, 20, 0.5, (v) => v + ' pt', (v, pushed) => changeSetting(kind, 'width', v, pushed)),
      slider('Opaklık', st.opacity ?? 1, 0.1, 1, 0.05, (v) => Math.round(v * 100) + '%', (v, pushed) => changeSetting(kind, 'opacity', v, pushed)));
    if (!o && S.tool === 'pen') hint('Düz çizgi için Shift.');
  }

  if (S.tool === 'sign') {
    const sigs = loadSignatures();
    add(h('button', { class: 'btn', onclick: openSignaturePad, html: icon('sign', 16) + 'Yeni imza çiz' }));
    if (sigs.length) {
      add(h('span', { class: 'hint' }, 'Kayıtlı imzalar:'));
      sigs.forEach((sig, i) => add(h('div', { class: 'sig-chip' + (S.placing && S.placing.src === sig.src ? ' active' : '') },
        h('img', { src: sig.src, onclick: () => { S.placing = sig; renderOptions(); toast('İmzayı yerleştirmek için sayfada bir yere tıklayın.'); } }),
        h('button', { class: 'x', title: 'Sil', onclick: () => { sigs.splice(i, 1); saveSignatures(sigs); if (S.placing === sig) S.placing = null; renderOptions(); }, html: icon('x', 12) }))));
    }
    if (S.placing) hint('Yerleştirmek için sayfaya tıklayın.');
  }
  if (S.tool === 'image') {
    add(h('button', { class: 'btn', onclick: pickImage, html: icon('image', 16) + 'Görsel seç' }));
    if (S.placing) hint('Yerleştirmek için sayfaya tıklayın.');
  }

  if (o) {
    add(h('div', { class: 'spacer' }));
    if (o.type === 'whiteout') hint('Beyaz alan seçili.');
    add(h('button', { class: 'btn ghost', title: 'Öne getir', onclick: () => reorder(1) }, 'Öne'),
      h('button', { class: 'btn ghost', title: 'Arkaya gönder', onclick: () => reorder(-1) }, 'Arkaya'),
      h('button', { class: 'btn ghost danger', onclick: deleteSelected, html: icon('trash', 16) + 'Sil' }));
  }
}

function reorder(dir) {
  const o = selectedObj();
  if (!o) return;
  const objs = S.sel.p.objs;
  const i = objs.indexOf(o);
  const j = dir > 0 ? objs.length - 1 : 0;
  if (i === j) return;
  pushHistory();
  objs.splice(i, 1);
  dir > 0 ? objs.push(o) : objs.unshift(o);
  renderObjs(S.sel.p);
}

function deleteSelected() {
  const o = selectedObj();
  if (!o) return;
  const p = S.sel.p;
  if (S.editing) S.editing = null;
  pushHistory();
  if (o.type === 'text' && o.replaces) {
    o.text = ''; // orijinal satır silinmiş olarak kalır
  } else {
    p.objs.splice(p.objs.indexOf(o), 1);
    S.sel = null;
  }
  renderObjs(p);
  renderOptions();
}

// ================================================================== metin düzenleme
function activateEditable(el, p) {
  const o = p.objs.find((q) => q.id === S.editing.id);
  el.classList.add('editing');
  try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  el.spellcheck = false;
  el.addEventListener('input', () => {
    o.text = el.innerText.replace(/\n$/, '');
    o._w = el.offsetWidth; o._h = el.offsetHeight;
    drawSelection(p);
  });
  el.addEventListener('paste', (e) => {
    e.preventDefault();
    document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
  });
}

function startEdit(p, o, { created = false, selectAll = false } = {}) {
  finishEdit();
  if (!created) pushHistory();
  S.editing = { p, id: o.id, created, start: JSON.stringify([o.text, o.size, o.family, o.bold, o.italic, o.color, o.x, o.y]) };
  S.sel = { p, id: o.id };
  renderObjs(p);
  renderOptions();
  const el = p.layer.querySelector(`.tobj[data-id="${o.id}"]`);
  if (!el) return;
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  if (!selectAll) range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function finishEdit() {
  if (!S.editing) return;
  const { p, id, created, start } = S.editing;
  S.editing = null;
  const o = p.objs.find((q) => q.id === id);
  const el = p.layer.querySelector(`.tobj[data-id="${id}"]`);
  if (o && el) o.text = el.innerText.replace(/\n$/, '');
  const unchanged = o && JSON.stringify([o.text, o.size, o.family, o.bold, o.italic, o.color, o.x, o.y]) === start;
  // Boş yeni metin ya da hiç değiştirilmeyen orijinal satır: nesneyi ve geçmiş kaydını geri al
  const discard = o && ((!o.text.trim() && !o.replaces) || (created && o.lineIdx != null && unchanged));
  if (discard) {
    p.objs.splice(p.objs.indexOf(o), 1);
    if (S.sel && S.sel.id === id) S.sel = null;
  }
  if (o && (discard ? created : unchanged && !created)) {
    S.undo.pop();
    updateUndoButtons();
  }
  window.getSelection().removeAllRanges();
  renderObjs(p);
  renderOptions();
}

function newTextAt(p, pt) {
  const st = settings.text;
  pushHistory();
  const o = { id: S.nextId++, type: 'text', x: pt[0], y: pt[1] - st.size * 0.6, text: '', ...st };
  p.objs.push(o);
  startEdit(p, o, { created: true });
}

function editLine(p, idx) {
  const l = p.lines[idx];
  // Yazının ve zeminin rengini ekrandaki sayfa görüntüsünden örnekle
  const col = p.canvas && p.canvas.width ? sampleColors(p.canvas, l.bbox, p.canvas.width / p.w) : null;
  pushHistory();
  const o = {
    id: S.nextId++, type: 'text', lineIdx: idx, replaces: l.bbox, text: l.text, bg: (col && col.bg) || '#ffffff',
    x: l.x, y: l.baseline - BASE[l.family] * l.size, size: Math.round(l.size * 10) / 10, family: l.family, bold: l.bold, italic: l.italic, color: (col && col.ink) || '#000000',
  };
  p.objs.push(o);
  startEdit(p, o, { created: true });
}

// ================================================================== fare olayları
function toPage(e, p) {
  const r = p.layer.getBoundingClientRect();
  return [(e.clientX - r.left) / S.zoom, (e.clientY - r.top) / S.zoom];
}

function distToSeg(pt, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  let t = len ? ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy));
}

function hitTest(p, pt, filter) {
  const tol = 4 / S.zoom;
  for (let i = p.objs.length - 1; i >= 0; i--) {
    const o = p.objs[i];
    if (filter && !filter(o)) continue;
    if (['pen', 'highlight', 'line'].includes(o.type)) {
      const pts = o.points.length === 1 ? [o.points[0], o.points[0]] : o.points;
      for (let k = 0; k < pts.length - 1; k++) if (distToSeg(pt, pts[k], pts[k + 1]) <= o.width / 2 + tol) return o;
      continue;
    }
    const [x0, y0, x1, y1] = bbox(o);
    if (pt[0] >= x0 - tol && pt[0] <= x1 + tol && pt[1] >= y0 - tol && pt[1] <= y1 + tol) return o;
  }
  return null;
}

function lineAt(p, pt) {
  const replaced = new Set(p.objs.filter((o) => o.lineIdx != null).map((o) => o.lineIdx));
  for (let i = p.lines.length - 1; i >= 0; i--) {
    if (replaced.has(i)) continue;
    const [x0, y0, x1, y1] = p.lines[i].bbox;
    if (pt[0] >= x0 - 2 && pt[0] <= x1 + 2 && pt[1] >= y0 - 1 && pt[1] <= y1 + 1) return i;
  }
  return -1;
}

function hoverLine(p, idx) {
  $$('.linebox.hover', p.layer).forEach((e) => e.classList.remove('hover'));
  if (idx >= 0) { const b = p.layer.querySelector(`.linebox[data-line="${idx}"]`); if (b) b.classList.add('hover'); }
}

const normRect = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];

function pointerDown(e, p) {
  if (e.button !== 0) return;
  if (S.editing && e.target.closest('.tobj.editing')) return; // imleç hareketi
  const pt = toPage(e, p);
  finishEdit();
  const tool = S.tool;

  if (tool === 'select' || tool === 'edittext' || tool === 'addtext') {
    if (e.target.dataset.handle && S.sel && S.sel.p === p) {
      const o = selectedObj();
      drag = { kind: 'resize', p, o, start: pt, orig: [...o.rect], snap: snapshot(), moved: false };
      p.layer.setPointerCapture(e.pointerId);
      return;
    }
    const textOnly = tool !== 'select' ? (o) => o.type === 'text' : null;
    const hit = hitTest(p, pt, textOnly);
    if (hit) {
      if (tool !== 'select' && hit.type === 'text' && S.sel && S.sel.id === hit.id) { startEdit(p, hit); return; }
      select(p, hit);
      drag = { kind: 'move', p, o: hit, start: pt, orig: { ...hit }, snap: snapshot(), moved: false };
      p.layer.setPointerCapture(e.pointerId);
      return;
    }
    if (tool === 'edittext') {
      const idx = lineAt(p, pt);
      if (idx >= 0) { editLine(p, idx); return; }
    }
    if (tool === 'addtext') { newTextAt(p, pt); return; }
    select(null);
    return;
  }

  select(null);
  if ((tool === 'sign' || tool === 'image')) {
    if (!S.placing) { tool === 'sign' ? openSignaturePad() : pickImage(); return; }
    placeImage(p, pt);
    return;
  }
  if (tool === 'eraser') {
    drag = { kind: 'erase', p, snap: snapshot(), moved: false };
    eraseAt(p, pt);
    p.layer.setPointerCapture(e.pointerId);
    return;
  }
  if (['whiteout', 'rect', 'ellipse'].includes(tool)) {
    const prev = h('div', { class: 'preview-rect ' + tool });
    p.layer.append(prev);
    drag = { kind: 'box', p, start: pt, cur: pt, prev };
    p.layer.setPointerCapture(e.pointerId);
    return;
  }
  if (['pen', 'highlight', 'line'].includes(tool)) {
    const st = tool === 'line' ? settings.shape : settings[tool];
    const s = svg('svg', { class: 'sobj preview', width: p.w, height: p.h, viewBox: `0 0 ${p.w} ${p.h}` });
    const pl = svg('polyline', { fill: 'none', stroke: st.color, 'stroke-width': st.width, 'stroke-opacity': st.opacity ?? 1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', points: `${pt[0]},${pt[1]} ${pt[0]},${pt[1]}` });
    s.append(pl);
    p.layer.append(s);
    drag = { kind: 'stroke', p, tool, st, points: [pt], pl, prevSvg: s };
    p.layer.setPointerCapture(e.pointerId);
  }
}

function pointerMove(e, p) {
  const pt = toPage(e, p);
  if (!drag) {
    if (S.tool === 'edittext') hoverLine(p, hitTest(p, pt, (o) => o.type === 'text') ? -1 : lineAt(p, pt));
    return;
  }
  if (drag.p !== p) return;
  const d = drag;
  if (d.kind === 'move' || d.kind === 'resize') {
    const dx = pt[0] - d.start[0], dy = pt[1] - d.start[1];
    if (!d.moved && Math.hypot(dx, dy) * S.zoom < 3) return;
    if (!d.moved) { pushHistory(d.snap); d.moved = true; }
    const o = d.o;
    if (d.kind === 'resize') {
      const [x0, y0] = d.orig;
      let w = Math.max(4, d.orig[2] - x0 + dx), hh = Math.max(4, d.orig[3] - y0 + dy);
      if (o.type === 'image' && !e.shiftKey) hh = w * ((d.orig[3] - y0) / (d.orig[2] - x0));
      o.rect = [x0, y0, x0 + w, y0 + hh];
    } else if (o.type === 'text') {
      o.x = d.orig.x + dx; o.y = d.orig.y + dy;
    } else if (o.rect) {
      o.rect = [d.orig.rect[0] + dx, d.orig.rect[1] + dy, d.orig.rect[2] + dx, d.orig.rect[3] + dy];
    } else if (o.points) {
      o.points = d.orig.points.map((q) => [q[0] + dx, q[1] + dy]);
    }
    renderObjs(p);
  } else if (d.kind === 'erase') {
    eraseAt(p, pt);
  } else if (d.kind === 'box') {
    d.cur = pt;
    const [x0, y0, x1, y1] = normRect(d.start, pt);
    Object.assign(d.prev.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
  } else if (d.kind === 'stroke') {
    if (d.tool === 'line' || e.shiftKey) {
      d.points = [d.points[0], pt];
    } else {
      const last = d.points[d.points.length - 1];
      if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) * S.zoom < 1.5) return;
      d.points.push(pt);
    }
    d.pl.setAttribute('points', d.points.map((q) => q.join(',')).join(' '));
  }
}

function pointerUp(e, p) {
  if (!drag || drag.p !== p) return;
  const d = drag;
  drag = null;
  try { p.layer.releasePointerCapture(e.pointerId); } catch {}
  if (d.kind === 'move' || d.kind === 'resize') {
    if (!d.moved && d.o.type === 'text' && S.tool !== 'select' && e.type === 'pointerup') startEdit(p, d.o);
    renderOptions();
  } else if (d.kind === 'erase') {
    if (d.moved) { S.undo.push(d.snap); S.redo = []; S.dirty = true; updateUndoButtons(); }
  } else if (d.kind === 'box') {
    d.prev.remove();
    const r = normRect(d.start, d.cur);
    if ((r[2] - r[0]) * S.zoom < 4 || (r[3] - r[1]) * S.zoom < 4) return;
    pushHistory();
    const st = settings.shape;
    const o = S.tool === 'whiteout'
      ? { id: S.nextId++, type: 'whiteout', rect: r, color: '#ffffff' }
      : { id: S.nextId++, type: S.tool, rect: r, color: st.color, width: st.width, opacity: st.opacity };
    p.objs.push(o);
    renderObjs(p);
  } else if (d.kind === 'stroke') {
    d.prevSvg.remove();
    let pts = d.points;
    if (d.tool === 'line' && pts.length < 2) return;
    if (pts.length > 2) pts = simplify(pts, 0.35);
    pushHistory();
    p.objs.push({ id: S.nextId++, type: d.tool, points: pts.map((q) => [round2(q[0]), round2(q[1])]), color: d.st.color, width: d.st.width, opacity: d.st.opacity ?? 1 });
    renderObjs(p);
  }
}

function dblClick(e, p) {
  if (S.tool !== 'select') return;
  const hit = hitTest(p, toPage(e, p), (o) => o.type === 'text');
  if (hit) startEdit(p, hit);
}

function eraseAt(p, pt) {
  const hit = hitTest(p, pt);
  if (!hit) return;
  drag.moved = true;
  p.objs.splice(p.objs.indexOf(hit), 1);
  renderObjs(p);
}

const round2 = (v) => Math.round(v * 100) / 100;

// Ramer–Douglas–Peucker çizgi sadeleştirme
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  let maxD = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSeg(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= eps) return [pts[0], pts[pts.length - 1]];
  return simplify(pts.slice(0, idx + 1), eps).slice(0, -1).concat(simplify(pts.slice(idx), eps));
}

// ================================================================== dokunmatik hareketler
// Çizim araçlarında tek parmak çizer; iki parmakla sayfa kaydırılır ve yakınlaştırılır.
function setupTouchGestures() {
  const pts = new Map();
  let g = null;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;

  bodyEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size < 2) return;
    e.stopPropagation();
    cancelDrag();
    const [a, b] = [...pts.values()];
    const r = bodyEl.getBoundingClientRect();
    const m = mid(a, b);
    g = { dist: dist(a, b), zoom: S.zoom, cx: (bodyEl.scrollLeft + m[0] - r.left) / S.zoom, cy: (bodyEl.scrollTop + m[1] - r.top) / S.zoom };
  }, true);

  bodyEl.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch' || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (!g || pts.size < 2) return;
    e.stopPropagation();
    e.preventDefault();
    const [a, b] = [...pts.values()];
    const m = mid(a, b);
    const r = bodyEl.getBoundingClientRect();
    const z = Math.max(0.25, Math.min(4, g.zoom * (dist(a, b) / g.dist)));
    if (Math.abs(z / S.zoom - 1) > 0.03) { S.zoom = z; applyZoom(); }
    bodyEl.scrollLeft = g.cx * S.zoom - (m[0] - r.left);
    bodyEl.scrollTop = g.cy * S.zoom - (m[1] - r.top);
  }, true);

  const up = (e) => {
    if (e.pointerType !== 'touch') return;
    pts.delete(e.pointerId);
    if (g) { e.stopPropagation(); if (pts.size < 2) g = null; }
  };
  bodyEl.addEventListener('pointerup', up, true);
  bodyEl.addEventListener('pointercancel', up, true);
}

/** Yarım kalan çizim/taşıma işlemini iz bırakmadan iptal eder */
function cancelDrag() {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.prev) d.prev.remove();
  if (d.prevSvg) d.prevSvg.remove();
  if (!d.moved) return;
  if (d.kind === 'move' || d.kind === 'resize') {
    restore(d.snap);
    S.undo.pop(); // taşıma başlarken eklenen geçmiş kaydı
    updateUndoButtons();
  } else if (d.kind === 'erase') {
    restore(d.snap); // silgi, geçmişe ancak parmak kalkınca yazar
  }
}

// ================================================================== klavye
function keydown(e) {
  if (!S.pdf || !root || !root.isConnected) return;
  const mod = e.metaKey || e.ctrlKey;
  if (S.editing) {
    // İmleç zaten satır başı/sonundayken tarayıcı Home/End ile tüm sayfayı kaydırır; bunu metin kutusuyla sınırla
    if (['Home', 'End', 'PageUp', 'PageDown'].includes(e.key) && !e.altKey) {
      e.preventDefault();
      const el = S.editing.p.layer.querySelector(`.tobj[data-id="${S.editing.id}"]`);
      const sel = window.getSelection();
      if (el && sel.rangeCount && (e.key === 'Home' || e.key === 'End')) {
        const toEnd = e.key === 'End';
        if (sel.modify && !mod) sel.modify(e.shiftKey ? 'extend' : 'move', toEnd ? 'forward' : 'backward', 'lineboundary');
        else {
          const r = document.createRange();
          r.selectNodeContents(el);
          r.collapse(!toEnd);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); finishEdit(); }
    else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    return;
  }
  const tag = (e.target.tagName || '').toLowerCase();
  if (['input', 'select', 'textarea'].includes(tag) || e.target.isContentEditable) return;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); setZoom(S.zoom * 1.2); return; }
  if (mod && e.key === '-') { e.preventDefault(); setZoom(S.zoom / 1.2); return; }
  if (mod) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); deleteSelected(); return; }
  if (e.key === 'Escape') { S.placing = null; select(null); return; }
  if (e.key === 'Enter' && S.sel) {
    const o = selectedObj();
    if (o && o.type === 'text') { e.preventDefault(); startEdit(S.sel.p, o); }
    return;
  }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key] && S.sel) {
    e.preventDefault();
    const o = selectedObj();
    const [dx, dy] = arrows[e.key].map((v) => v * (e.shiftKey ? 10 : 1));
    pushHistory();
    if (o.type === 'text') { o.x += dx; o.y += dy; }
    else if (o.rect) o.rect = [o.rect[0] + dx, o.rect[1] + dy, o.rect[2] + dx, o.rect[3] + dy];
    else if (o.points) o.points = o.points.map((q) => [q[0] + dx, q[1] + dy]);
    renderObjs(S.sel.p);
    return;
  }
  const t = TOOLDEFS.find((x) => x.key === e.key.toLowerCase());
  if (t) setTool(t.id);
}

// ================================================================== görsel & imza
function pickImage() {
  const inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
  inp.addEventListener('change', async () => {
    const f = inp.files[0];
    if (!f) return;
    let src = await readAsDataURL(f);
    const img = await loadImg(src);
    if (!/^data:image\/(png|jpe?g)/.test(src)) { // webp/gif → png
      const c = h('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      src = c.toDataURL('image/png');
    }
    S.placing = { src, w: img.naturalWidth, h: img.naturalHeight, kind: 'image' };
    if (S.tool !== 'image') setTool('image', true);
    renderOptions();
    toast('Görseli yerleştirmek için sayfada bir yere tıklayın.');
  });
  inp.click();
}

const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

function placeImage(p, pt) {
  const pl = S.placing;
  const maxW = pl.kind === 'image' ? Math.min(pl.w * 0.75, p.w * 0.6) : Math.min(170, p.w * 0.4);
  const w = maxW, hh = w * (pl.h / pl.w);
  pushHistory();
  const o = { id: S.nextId++, type: 'image', src: pl.src, rect: [pt[0] - w / 2, pt[1] - hh / 2, pt[0] + w / 2, pt[1] + hh / 2].map(round2) };
  p.objs.push(o);
  if (pl.kind === 'image') S.placing = null;
  S.tool = 'select';
  setTool('select', true);
  select(p, o);
  renderObjs(p);
}

function openSignaturePad() {
  const W = 640, H = 240;
  const dpr = window.devicePixelRatio || 1;
  const canvas = h('canvas', { class: 'sig-canvas', width: W * dpr, height: H * dpr, style: { width: '100%', aspectRatio: `${W} / ${H}` } });
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  let color = '#111111', width = 3, drawing = false, last = null, empty = true;
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)]; };
  canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); dot(last); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const q = pos(e);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...q); ctx.stroke();
    last = q; empty = false;
  });
  canvas.addEventListener('pointerup', () => { drawing = false; });
  const dot = (q) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(q[0], q[1], width / 2, 0, Math.PI * 2); ctx.fill(); empty = false; };

  const colorBtns = ['#111111', '#1d4ed8', '#b91c1c'].map((c) => h('button', { class: 'swatch' + (c === color ? ' active' : ''), style: { background: c }, onclick: (e) => { color = c; $$('.swatch', e.target.parentElement).forEach((b) => b.classList.toggle('active', b === e.target)); } }));
  const widthSel = h('select', {}, h('option', { value: 2 }, 'İnce'), h('option', { value: 3, selected: true }, 'Normal'), h('option', { value: 5 }, 'Kalın'));
  widthSel.addEventListener('change', () => (width = +widthSel.value));

  const close = () => overlay.remove();
  const overlay = h('div', { class: 'modal-bg', onpointerdown: (e) => { if (e.target === overlay) close(); } },
    h('div', { class: 'modal' },
      h('h3', {}, 'İmzanızı çizin'),
      h('div', { class: 'sig-wrap' }, canvas, h('div', { class: 'sig-line' })),
      h('div', { class: 'modal-row' },
        h('div', { class: 'swatches' }, ...colorBtns), widthSel,
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn ghost', onclick: () => { ctx.clearRect(0, 0, W, H); empty = true; } }, 'Temizle'),
        h('button', { class: 'btn ghost', onclick: close }, 'İptal'),
        h('button', { class: 'btn primary', onclick: () => {
          if (empty) return toast('Önce imzanızı çizin.', 'error');
          const sig = trimCanvas(canvas);
          const list = loadSignatures();
          list.unshift(sig);
          saveSignatures(list);
          S.placing = sig;
          close();
          setTool('sign', true);
          toast('İmzayı yerleştirmek için sayfada bir yere tıklayın.');
        } }, 'Kaydet ve yerleştir'))));
  document.body.append(overlay);
}

function trimCanvas(c) {
  const ctx = c.getContext('2d');
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const out = h('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { src: out.toDataURL('image/png'), w: out.width, h: out.height, kind: 'sign' };
}

// ================================================================== kaydet
async function save() {
  if (!S.pdf) return;
  finishEdit();
  if (!S.pages.some((p) => p.objs.length)) return toast('Henüz bir değişiklik yapılmadı.');
  busy(true, 'PDF kaydediliyor…');
  try {
    const res = await applyEdits(S.file, S.pages);
    download(res.blob, res.filename);
    S.dirty = false;
    toast('Kaydedildi: ' + res.filename, 'success');
  } catch (e) {
    console.error(e);
    toast('Kaydedilemedi: ' + ((e && e.message) || e), 'error');
  } finally {
    busy(false);
  }
}

const dataUrlBytes = (u) => { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };

/** Editördeki nesneleri PDF'e yazar. Koordinatlar görsel (ekranda görünen) pt koordinatlarıdır. */
async function applyEdits(file, pages) {
  const { degrees, LineCapStyle } = await lib('PDFLib');
  const doc = await openDoc(await readBytes(file));
  const imgCache = new Map();
  for (let i = 0; i < pages.length; i++) {
    const objs = pages[i].objs;
    if (!objs.length) continue;
    const page = doc.getPage(i);
    const g = geom(page);
    // 1) Değiştirilen/silinen orijinal satırların üstü zemin rengiyle kapatılır
    for (const o of objs) {
      if (o.type !== 'text' || !o.replaces) continue;
      const [x0, y0, x1, y1] = o.replaces;
      const hh = y1 - y0;
      page.drawRectangle({ ...g.rect(x0 - 1, y0 + hh * 0.04, x1 + 1, y1 - hh * 0.02), color: hexColor(o.bg || '#ffffff') });
    }
    // 2) Nesneler oluşturulma sırasıyla çizilir
    for (const o of objs) {
      const op = o.opacity ?? 1;
      if (o.type === 'whiteout') {
        page.drawRectangle({ ...g.rect(...o.rect), color: hexColor(o.color || '#ffffff') });
      } else if (o.type === 'pen' || o.type === 'highlight' || o.type === 'line') {
        let pts = o.points.map((q) => g.pt(q[0], q[1]));
        if (pts.length === 1) pts = [pts[0], [pts[0][0] + 0.01, pts[0][1]]];
        const path = pts.map((q, k) => `${k ? 'L' : 'M'}${q[0].toFixed(2)} ${(-q[1]).toFixed(2)}`).join(' ');
        page.drawSvgPath(path, { x: 0, y: 0, borderColor: hexColor(o.color), borderWidth: +o.width || 2, borderOpacity: op, borderLineCap: LineCapStyle.Round });
      } else if (o.type === 'rect') {
        page.drawRectangle({ ...g.rect(...o.rect), borderColor: hexColor(o.color), borderWidth: +o.width || 2, borderOpacity: op });
      } else if (o.type === 'ellipse') {
        const r = g.rect(...o.rect);
        page.drawEllipse({ x: r.x + r.width / 2, y: r.y + r.height / 2, xScale: r.width / 2, yScale: r.height / 2, borderColor: hexColor(o.color), borderWidth: +o.width || 2, borderOpacity: op });
      } else if (o.type === 'image') {
        let img = imgCache.get(o.src);
        if (!img) {
          const bytes = dataUrlBytes(o.src);
          img = /^data:image\/jpe?g/.test(o.src) ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
          imgCache.set(o.src, img);
        }
        const [x0, y0, x1, y1] = o.rect;
        const [x, y] = g.pt(x0, y1);
        page.drawImage(img, { x, y, width: x1 - x0, height: y1 - y0, rotate: degrees(g.R) });
      } else if (o.type === 'text') {
        if (!o.text.trim()) continue;
        const font = await embedFont(doc, o.family, o.bold, o.italic);
        const size = +o.size || 12;
        const base = o.y + (BASE[o.family] || 0.947) * size;
        o.text.split('\n').forEach((line, k) => {
          if (!line) return;
          const [x, y] = g.pt(o.x, base + k * size * 1.2);
          page.drawText(safeText(font, line), { x, y, size, font, color: hexColor(o.color), rotate: degrees(g.R) });
        });
      }
    }
  }
  return pdfResult(doc, `${stem(file.name)}_duzenlendi.pdf`);
}
