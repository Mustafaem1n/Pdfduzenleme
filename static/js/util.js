// Tüm işlemler tarayıcıda yapılır; dosyalar hiçbir sunucuya gönderilmez.
// Yollar göreli: site alan adının kökünde de, bir alt dizinde de (ör. /pdf/) çalışır.
// "legacy" pdf.js derlemesi eski tarayıcılar için gerekli yamaları içerir.
import * as pdfjsLib from '../vendor/pdf.min.mjs';

export { pdfjsLib };
export const VENDOR = new URL('../vendor/', import.meta.url).href;
export const FONTS = new URL('../fonts/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = VENDOR + 'pdf.worker.min.mjs';

/** pdf.js ile PDF açar (görüntüleme, metin okuma, görsele çevirme) */
export function loadPdf(bytes, password) {
  // pdf.js veriyi worker'a aktarırken tamponu devralır; kopya veriyoruz
  return pdfjsLib.getDocument({
    data: bytes.slice(),
    password,
    cMapUrl: VENDOR + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: VENDOR + 'standard_fonts/',
    isEvalSupported: false,
  }).promise;
}

// ------------------------------------------------------------------ kütüphaneleri ihtiyaç anında yükleme
const scripts = {};
export function loadScript(name) {
  if (!scripts[name]) {
    scripts[name] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = VENDOR + name;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => { delete scripts[name]; reject(new Error('Gerekli bileşen yüklenemedi (' + name + '). İnternet bağlantınızı kontrol edip tekrar deneyin.')); };
      document.head.append(s);
    });
  }
  return scripts[name];
}

export async function lib(name) {
  const map = {
    PDFLib: 'pdf-lib.min.js', fontkit: 'fontkit.umd.min.js', JSZip: 'jszip.min.js', pako: 'pako_inflate.min.js',
    XLSX: 'xlsx.full.min.js', PptxGenJS: 'pptxgen.bundle.js', docx: 'docx-preview.min.js', Tesseract: 'tesseract/tesseract.min.js',
  };
  if (name === 'docx') await lib('JSZip');
  if (!window[name]) await loadScript(map[name]);
  return window[name];
}

/** Türkçe karakterleri destekleyen fontlar (Liberation: Arial / Times / Courier ile aynı ölçülerde) */
const FONT_FILES = { sans: 'LiberationSans', serif: 'LiberationSerif', mono: 'LiberationMono' };
const fontCache = {};
export function fontBytes(family = 'sans', bold = false, italic = false) {
  const style = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';
  const file = `${FONT_FILES[family] || FONT_FILES.sans}-${style}.ttf`;
  if (!fontCache[file]) {
    fontCache[file] = fetch(FONTS + file).then((r) => {
      if (!r.ok) throw new Error('Yazı tipi yüklenemedi.');
      return r.arrayBuffer();
    }).catch((e) => { delete fontCache[file]; throw e; });
  }
  return fontCache[file];
}

export const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export const stem = (name) => String(name || 'belge').replace(/\.[^.]+$/, '') || 'belge';
export const readBytes = async (file) => new Uint8Array(await file.arrayBuffer());

/** pdf.js sayfasını tuvale çizer. `noText` ile yazılar çizilmez (düzenlenebilir dönüştürmelerde arka plan için). */
export async function renderPage(page, scale, { noText = false, background = '#ffffff' } = {}) {
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(vp.width));
  c.height = Math.max(1, Math.round(vp.height));
  const ctx = c.getContext('2d', { willReadFrequently: false });
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, c.width, c.height);
  if (noText) { ctx.fillText = () => {}; ctx.strokeText = () => {}; }
  await page.render({ canvasContext: ctx, viewport: vp, background }).promise;
  return c;
}

export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    if (canvas.toBlob) canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Görsel oluşturulamadı (bellek yetersiz olabilir).'))), type, quality);
    else { // çok eski tarayıcılar
      const bin = atob(canvas.toDataURL(type, quality).split(',')[1]);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      resolve(new Blob([arr], { type }));
    }
  });
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(c));
  }
  return el;
}

let toastTimer;
export function toast(msg, type = 'info') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast ' + type;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), type === 'error' ? 6000 : 3500);
}

export function busy(on, text = 'İşleniyor…', progress = null) {
  $('#busy').hidden = !on;
  $('#busy-text').textContent = text;
  const pr = $('#busy-progress');
  pr.hidden = progress == null;
  if (progress != null) $('#busy-bar').style.width = Math.round(progress * 100) + '%';
}

export function download(blob, filename) {
  if (window.navigator.msSaveOrOpenBlob) return window.navigator.msSaveOrOpenBlob(blob, filename); // eski Edge
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function formatSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

export function readAsDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

/** Sürükle-bırak + tıkla dosya seçme alanı */
export function dropzone({ accept = '.pdf', multiple = false, title, hint, onFiles }) {
  const input = h('input', { type: 'file', accept, multiple, hidden: true });
  const zone = h('div', { class: 'dropzone', tabindex: 0, role: 'button', 'aria-label': title || 'Dosya seç' },
    h('div', { class: 'dz-icon', html: icon('upload', 30) }),
    h('div', { class: 'dz-title' }, title || (multiple ? 'Dosyaları buraya bırakın' : 'Dosyayı buraya bırakın')),
    h('div', { class: 'dz-hint' }, hint || 'veya seçmek için tıklayın / dokunun'),
    input);
  zone.addEventListener('click', (e) => { if (e.target !== input) input.click(); });
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { if (input.files.length) onFiles([...input.files]); input.value = ''; });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('over');
    const files = [...e.dataTransfer.files];
    if (files.length) onFiles(multiple ? files : [files[0]]);
  });
  // Sayfanın herhangi bir yerine bırakılan dosyayı tarayıcı açmasın
  zone.addEventListener('dragenter', (e) => e.preventDefault());
  zone.pick = () => input.click();
  return zone;
}

export async function renderThumb(pdf, pageNo, width = 150, rotation = 0) {
  const page = await pdf.getPage(pageNo);
  const vp0 = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
  const scale = (width / vp0.width) * (window.devicePixelRatio || 1);
  const vp = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
  const c = h('canvas');
  c.width = vp.width;
  c.height = vp.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return c;
}

const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  pages: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="9" rx="1.5"/><rect x="3" y="15" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/>',
  merge: '<path d="M6 3v5a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v5"/><path d="M18 3v5a4 4 0 0 1-4 4"/><path d="M15 18l3 3 3-3"/>',
  split: '<path d="M12 3v7M12 10l-6 6v5M12 10l6 6v5"/><path d="M9 6l3-3 3 3"/>',
  word: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13l1.5 5 2.5-4 2.5 4 1.5-5"/>',
  ppt: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M9.5 19v-6h2.5a2 2 0 0 1 0 4H9.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  toPdf: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 18v-6M9 15l3 3 3-3"/>',
  compress: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  watermark: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  number: '<path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  ocr: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 12h8M8 9h8M8 15h5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  select: '<path d="M5 3l14 8-6 2-3 6z"/>',
  textEdit: '<path d="M4 7V5h12v2M10 5v14M7 19h6"/><path d="M15 19l5-5-2-2-5 5v2z"/>',
  textAdd: '<path d="M4 7V5h14v2M11 5v14M8 19h6"/>',
  whiteout: '<path d="M3 17l7-7 7 7-4 4H7z" /><path d="M10 10l5-5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3l-5 5"/><path d="M3 21h18"/>',
  highlight: '<path d="M9 11l-5 5v4h4l5-5"/><path d="M9 11l6-6 4 4-6 6z"/><path d="M14 20h7"/>',
  pen: '<path d="M12 20c-2 0-6 1-9-1 3-1 3-4 5-6"/><path d="M8 13l9-9 3 3-9 9-4 1z"/>',
  line: '<path d="M5 19L19 5"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="7"/>',
  eraser: '<path d="M7 21h13"/><path d="M5 15l9-9a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-8 8H9z"/><path d="M9 11l6 6"/>',
  sign: '<path d="M3 17c3-6 5-10 7-10 3 0-4 11 0 11 2 0 3-3 5-3s1 3 3 3h3"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6M11 8v6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6"/>',
  save: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  rotL: '<path d="M4 4v5h5"/><path d="M4.5 9A8 8 0 1 1 6 17"/>',
  rotR: '<path d="M20 4v5h-5"/><path d="M19.5 9A8 8 0 1 0 18 17"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  redact: '<rect x="3" y="5" width="18" height="4" rx="1" fill="currentColor"/><path d="M3 13h8M3 17h12"/><rect x="13" y="12" width="8" height="6" rx="1" fill="currentColor"/>',
  nup: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h18"/>',
  blank: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M9.5 13.5l5 5M14.5 13.5l-5 5"/>',
  excel: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8.5 12.5l5 6M13.5 12.5l-5 6"/>',
  text: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>',
  images: '<rect x="7" y="3" width="14" height="14" rx="2"/><path d="M3 7v12a2 2 0 0 0 2 2h12"/><circle cx="12" cy="8" r="1.5"/><path d="M21 13l-4-4-7 7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  flatten: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  repair: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 1.3-1.3a4 4 0 0 0-5-5L3 10l5-5 3 3z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  auto: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
};

export function icon(name, size = 20) {
  return `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}
