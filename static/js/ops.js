// Tüm PDF işlemleri: tamamen tarayıcıda, dosyalar cihazdan çıkmaz.
// Her işlem { blob, filename, info } döndürür.
import { lib, loadPdf, fontBytes, readBytes, renderPage, canvasToBlob, stem, busy, sleep, pdfjsLib, VENDOR } from './util.js';
import { pageItems, groupLines, plainText, buildIndex, rangeRects, lowerKeepLength, sampleColors } from './text.js';

const MM = 72 / 25.4;
const PDF_TYPE = 'application/pdf';
// iOS Safari tuval sınırı ~16.7 milyon piksel; altında kalıyoruz
const MAX_CANVAS_PX = 15e6;

// ================================================================== ortak yardımcılar
function progress(text, i, n) {
  busy(true, n > 1 ? `${text} (${i + 1}/${n})` : text, n > 1 ? (i + 1) / n : null);
  return sleep(0); // arayüzün güncellenmesine izin ver
}

async function openDoc(src, { password } = {}) {
  const { PDFDocument } = await lib('PDFLib');
  const bytes = src instanceof Uint8Array ? src : await readBytes(src);
  const opts = { updateMetadata: false, throwOnInvalidObject: false };
  try {
    return await PDFDocument.load(bytes, password != null ? { ...opts, password } : opts);
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/encrypt|password/i.test(msg)) {
      if (password != null) throw new Error('Şifre yanlış.');
      // Yalnızca "sahip şifresi" olan (açılış şifresi boş) PDF'ler sessizce açılır
      try { return await PDFDocument.load(bytes, { ...opts, password: '' }); } catch { /* aşağıda */ }
      throw new Error('Bu PDF şifreli. Önce “Şifre Kaldır” aracını kullanın.');
    }
    throw new Error('PDF açılamadı. Dosya bozuk olabilir; “PDF Onar” aracını deneyin.');
  }
}

async function openView(src, password) {
  const bytes = src instanceof Uint8Array ? src : await readBytes(src);
  try {
    return await loadPdf(bytes, password);
  } catch (e) {
    if (e && e.name === 'PasswordException') throw new Error(password ? 'Şifre yanlış.' : 'Bu PDF şifreli. Önce “Şifre Kaldır” aracını kullanın.');
    throw new Error('PDF açılamadı: ' + ((e && e.message) || e));
  }
}

async function newDoc() {
  const { PDFDocument } = await lib('PDFLib');
  return PDFDocument.create();
}

async function pdfResult(doc, filename, info) {
  const bytes = await doc.save({ useObjectStreams: true });
  return { blob: new Blob([bytes], { type: PDF_TYPE }), filename, info };
}

async function zipResult(entries, filename, info) {
  const JSZip = await lib('JSZip');
  const z = new JSZip();
  for (const [name, data] of entries) z.file(name, data);
  busy(true, 'ZIP dosyası hazırlanıyor…');
  const blob = await z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { blob, filename, info };
}

export function parseRanges(spec, n) {
  const groups = [];
  for (let part of String(spec || '').split(/[;,]/)) {
    part = part.trim();
    if (!part) continue;
    let a, b;
    const m = part.match(/^(\d*)\s*-\s*(\d*)$/);
    if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : n; } else if (/^\d+$/.test(part)) { a = b = +part; } else throw new Error('Geçersiz aralık: ' + part);
    a = Math.max(1, a); b = Math.min(n, b);
    if (a > b) throw new Error('Geçersiz aralık: ' + part);
    groups.push(Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));
  }
  if (!groups.length) throw new Error('Sayfa aralığı boş.');
  return groups;
}

const targetPages = (spec, n) => (String(spec || '').trim() ? [...new Set(parseRanges(spec, n).flat())] : Array.from({ length: n }, (_, i) => i));

function hexColor(h) {
  const { rgb } = window.PDFLib;
  let s = String(h || '#000000').replace('#', '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s, 16) || 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** pdf-lib sayfası için görsel (ekranda görünen) koordinatları PDF koordinatlarına çevirir */
function geom(page) {
  const cb = page.getCropBox();
  const R = (((page.getRotation().angle || 0) % 360) + 360) % 360;
  const { x, y, width: w, height: h } = cb;
  const vw = R % 180 ? h : w, vh = R % 180 ? w : h;
  const pt = (vx, vy) => (R === 90 ? [x + vy, y + vx] : R === 180 ? [x + w - vx, y + vy] : R === 270 ? [x + w - vy, y + h - vx] : [x + vx, y + h - vy]);
  const rect = (x0, y0, x1, y1) => {
    const a = pt(x0, y0), b = pt(x1, y1);
    return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) };
  };
  return { R, vw, vh, pt, rect, cb };
}

/** Belgeye Türkçe destekli yazı tipi gömer (yalnızca kullanılan karakterler) */
async function embedFont(doc, family = 'sans', bold = false, italic = false) {
  doc.__fonts = doc.__fonts || {};
  const key = `${family}-${bold}-${italic}`;
  if (!doc.__fonts[key]) {
    if (!doc.__fontkit) { doc.registerFontkit(await lib('fontkit')); doc.__fontkit = true; }
    doc.__fonts[key] = doc.embedFont(await fontBytes(family, bold, italic), { subset: true });
  }
  return doc.__fonts[key];
}

/** Yazı tipinde olmayan karakterleri temizler (aksi halde boş kutu çıkar) */
function safeText(font, s) {
  const fk = font && font.embedder && font.embedder.font;
  if (!fk || !fk.hasGlyphForCodePoint) return String(s);
  let out = '';
  for (const ch of String(s)) out += ch === ' ' || fk.hasGlyphForCodePoint(ch.codePointAt(0)) ? ch : '?';
  return out;
}

function scaleFor(w, h, scale) {
  const max = Math.sqrt(MAX_CANVAS_PX / Math.max(1, w * h));
  return Math.min(scale, max);
}

const isPdfBytes = (b) => { for (let i = 0; i < Math.min(1024, b.length - 4); i++) if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46) return true; return false; };
const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

function jpegOrientation(b) {
  if (!isJpeg(b)) return 1;
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) return 1;
    const marker = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10, le = b[t] === 0x49;
      const u16 = (o) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
      const u32 = (o) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
      const ifd = t + u32(t + 4), n = u16(ifd);
      for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (u16(e) === 0x0112) return u16(e + 8); }
      return 1;
    }
    if (marker === 0xda) return 1;
    i += 2 + len;
  }
  return 1;
}

function loadImageEl(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Görsel okunamadı. Desteklenen biçimler: JPG, PNG, WEBP, GIF, BMP.')); };
    img.src = url;
  });
}

/** Görsel dosyasını PDF'e gömülebilir hale getirir (JPG/PNG; diğerleri dönüştürülür, EXIF yönü düzeltilir) */
async function embeddableImage(doc, file) {
  const bytes = await readBytes(file);
  if (isPng(bytes)) { try { return await doc.embedPng(bytes); } catch { /* aşağıda tuvalle dene */ } }
  if (isJpeg(bytes) && jpegOrientation(bytes) === 1) { try { return await doc.embedJpg(bytes); } catch { /* aşağıda */ } }
  const img = await loadImageEl(new Blob([bytes], { type: file.type || 'image/*' }));
  if (!img.naturalWidth) throw new Error(`“${file.name}” okunamadı. Desteklenen biçimler: JPG, PNG, WEBP, GIF, BMP.`);
  const c = document.createElement('canvas');
  const s = scaleFor(img.naturalWidth, img.naturalHeight, 1);
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  const ctx = c.getContext('2d');
  const photo = isJpeg(bytes) || /jpe?g|webp|heic|heif|avif/i.test(file.type || file.name);
  if (photo) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const out = await canvasToBlob(c, photo ? 'image/jpeg' : 'image/png', 0.92);
  const ob = new Uint8Array(await out.arrayBuffer());
  return photo ? doc.embedJpg(ob) : doc.embedPng(ob);
}

/** Bir sayfayı görüntü olarak yeni belgeye ekler */
async function addRasterPage(out, canvas, wPt, hPt, quality = 0.88) {
  const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
  const page = out.addPage([wPt, hPt]);
  page.drawImage(img, { x: 0, y: 0, width: wPt, height: hPt });
  return page;
}

// ================================================================== birleştir / ayır / sayfalar
export async function merge(files) {
  const out = await newDoc();
  for (let i = 0; i < files.length; i++) {
    await progress('Birleştiriliyor…', i, files.length);
    const f = files[i];
    const head = new Uint8Array(await f.slice(0, 1100).arrayBuffer());
    if (isPdfBytes(head)) {
      const src = await openDoc(f);
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
    } else {
      const img = await embeddableImage(out, f);
      const w = img.width * 0.75, h = img.height * 0.75;
      out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
    }
  }
  return pdfResult(out, 'birlestirilmis.pdf');
}

export async function split(file, { mode = 'ranges', ranges = '' }) {
  const src = await openDoc(file);
  const n = src.getPageCount();
  let groups;
  if (mode === 'each') groups = Array.from({ length: n }, (_, i) => [i]);
  else if (mode === 'every') { const k = Math.max(1, parseInt(ranges, 10) || 1); groups = []; for (let i = 0; i < n; i += k) groups.push(Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j)); }
  else groups = parseRanges(ranges, n);
  const make = async (idx) => { const out = await newDoc(); (await out.copyPages(src, idx)).forEach((p) => out.addPage(p)); return out.save({ useObjectStreams: true }); };
  if (mode === 'extract') {
    const out = await newDoc();
    (await out.copyPages(src, groups.flat())).forEach((p) => out.addPage(p));
    return pdfResult(out, `${stem(file.name)}_secilen.pdf`);
  }
  const entries = [];
  for (let i = 0; i < groups.length; i++) {
    await progress('Ayrılıyor…', i, groups.length);
    const g = groups[i];
    entries.push([g.length === 1 ? `sayfa_${g[0] + 1}.pdf` : `sayfa_${g[0] + 1}-${g[g.length - 1] + 1}.pdf`, await make(g)]);
  }
  return zipResult(entries, `${stem(file.name)}_parcalar.zip`, `${entries.length} dosya`);
}

export async function rearrange(file, items) {
  const { degrees } = await lib('PDFLib');
  const src = await openDoc(file);
  const out = await newDoc();
  if (!items.length) throw new Error('En az bir sayfa kalmalı.');
  const copies = await out.copyPages(src, items.filter((it) => !it.blank).map((it) => it.src));
  let k = 0, last = null;
  for (const it of items) {
    if (it.blank) {
      const ref = last ? last.getSize() : src.getPage(0).getSize();
      last = out.addPage([ref.width, ref.height]);
      continue;
    }
    const p = out.addPage(copies[k++]);
    if (it.rotate) p.setRotation(degrees((p.getRotation().angle + it.rotate) % 360));
    last = p;
  }
  return pdfResult(out, `${stem(file.name)}_sayfalar.pdf`);
}

export async function nup(file, { per_sheet = 2, paper = 'a4', margin = 8, border = false, order = 'row' }) {
  const { degrees, rgb } = await lib('PDFLib');
  const PAPER = { a4: [595.28, 841.89], a3: [841.89, 1190.55], a5: [419.53, 595.28], letter: [612, 792], legal: [612, 1008] };
  const GRID = { 1: [1, 1], 2: [2, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2], 9: [3, 3], 16: [4, 4] };
  per_sheet = +per_sheet;
  const [cols, rows] = GRID[per_sheet] || GRID[2];
  const src = await openDoc(file);
  const out = await newDoc();
  const g0 = geom(src.getPage(0));
  const [pw, ph] = PAPER[paper] || PAPER.a4;
  const fit = (W, H) => Math.min(W / cols / g0.vw, H / rows / g0.vh);
  const landscape = per_sheet === 1 ? g0.vw > g0.vh : fit(ph, pw) > fit(pw, ph);
  const W = landscape ? ph : pw, H = landscape ? pw : ph;
  const m = (+margin || 0) * MM, gap = per_sheet > 1 ? m / 2 : 0;
  const cw = (W - 2 * m - gap * (cols - 1)) / cols, ch = (H - 2 * m - gap * (rows - 1)) / rows;
  if (cw < 20 || ch < 20) throw new Error('Kenar boşluğu çok büyük.');
  let sheet = null;
  const n = src.getPageCount();
  for (let i = 0; i < n; i++) {
    if (i % 10 === 0) await progress('Sayfalar yerleştiriliyor…', i, n);
    const k = i % per_sheet;
    if (k === 0) sheet = out.addPage([W, H]);
    const r = order === 'row' ? Math.floor(k / cols) : k % rows;
    const c = order === 'row' ? k % cols : Math.floor(k / rows);
    const cellX = m + c * (cw + gap), cellY = H - m - (r + 1) * ch - r * gap;
    const sp = src.getPage(i);
    const g = geom(sp);
    const s = Math.min(cw / g.vw, ch / g.vh);
    const dw = g.vw * s, dh = g.vh * s;
    const left = cellX + (cw - dw) / 2, bottom = cellY + (ch - dh) / 2;
    // İçeriği olmayan (boş) sayfalar gömülemez; hücre boş bırakılır
    const emb = sp.node.Contents() ? await out.embedPage(sp, { left: g.cb.x, bottom: g.cb.y, right: g.cb.x + g.cb.width, top: g.cb.y + g.cb.height }) : null;
    if (emb) {
      const pos = { 0: [left, bottom], 90: [left, bottom + dh], 180: [left + dw, bottom + dh], 270: [left + dw, bottom] }[g.R];
      sheet.drawPage(emb, { x: pos[0], y: pos[1], xScale: s, yScale: s, rotate: degrees(-g.R) });
    }
    if (border === true || border === 'true') sheet.drawRectangle({ x: left, y: bottom, width: dw, height: dh, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
  }
  return pdfResult(out, `${stem(file.name)}_${per_sheet}li.pdf`);
}

/** Sayfanın boş olmayan bölgesi (görsel pt) */
async function contentBox(vpage) {
  const vp = vpage.getViewport({ scale: 1 });
  const s = scaleFor(vp.width, vp.height, 0.75);
  const c = await renderPage(vpage, s);
  const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1, ink = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 < 235) {
        ink++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  c.width = c.height = 0;
  return { box: x1 < 0 ? null : [x0 / s, y0 / s, (x1 + 1) / s, (y1 + 1) / s], ink: ink / (width * height) };
}

export async function removeBlank(file, { sensitivity = 'normal' }) {
  const bytes = await readBytes(file);
  const doc = await openDoc(bytes);
  const view = await openView(bytes);
  const limit = { strict: 0.0005, normal: 0.003, loose: 0.012 }[sensitivity] || 0.003;
  const blank = [];
  for (let i = 0; i < view.numPages; i++) {
    await progress('Boş sayfalar aranıyor…', i, view.numPages);
    const page = await view.getPage(i + 1);
    const tc = await page.getTextContent();
    if (tc.items.some((it) => it.str && it.str.trim())) continue;
    const { ink } = await contentBox(page);
    if (ink <= limit) blank.push(i);
  }
  if (!blank.length) throw new Error('Boş sayfa bulunamadı.');
  if (blank.length === view.numPages) throw new Error('Tüm sayfalar boş görünüyor; dosya değiştirilmedi.');
  for (const i of blank.reverse()) doc.removePage(i);
  return pdfResult(doc, `${stem(file.name)}_temiz.pdf`, `${blank.length} boş sayfa silindi`);
}

// ================================================================== sayfaya yazı / kırpma
export async function watermark(file, { text, size = 60, color = '#e5484d', opacity = 0.25, angle = 45, pages = '' }) {
  const { degrees } = await lib('PDFLib');
  const doc = await openDoc(file);
  const font = await embedFont(doc, 'sans', true);
  const t = safeText(font, text);
  size = +size; angle = +angle;
  for (const i of targetPages(pages, doc.getPageCount())) {
    const page = doc.getPage(i);
    const g = geom(page);
    const [cx, cy] = g.pt(g.vw / 2, g.vh / 2);
    const A = ((angle + g.R) * Math.PI) / 180;
    const w = font.widthOfTextAtSize(t, size), hh = size * 0.35;
    page.drawText(t, {
      x: cx - (w / 2) * Math.cos(A) + hh * Math.sin(A), y: cy - (w / 2) * Math.sin(A) - hh * Math.cos(A),
      size, font, color: hexColor(color), opacity: +opacity, rotate: degrees(angle + g.R),
    });
  }
  return pdfResult(doc, `${stem(file.name)}_filigran.pdf`);
}

export async function pageNumbers(file, { position = 'bottom-center', fmt = '{n}', start = 1, size = 11, color = '#000000', skip_first = false }) {
  const { degrees } = await lib('PDFLib');
  const doc = await openDoc(file);
  const font = await embedFont(doc, 'sans');
  const skip = skip_first === true || skip_first === 'true';
  const n = doc.getPageCount();
  const total = n + (+start) - 1 - (skip ? 1 : 0);
  const margin = 28;
  size = +size;
  const [vpos, hpos] = position.split('-');
  doc.getPages().forEach((page, i) => {
    if (skip && i === 0) return;
    const label = safeText(font, fmt.replace('{n}', i + (+start) - (skip ? 1 : 0)).replace('{total}', total));
    const g = geom(page);
    const w = font.widthOfTextAtSize(label, size);
    const vy = vpos === 'top' ? margin : g.vh - margin + size * 0.3;
    const vx = hpos === 'left' ? margin : hpos === 'right' ? g.vw - margin - w : (g.vw - w) / 2;
    const [x, y] = g.pt(vx, vy);
    page.drawText(label, { x, y, size, font, color: hexColor(color), rotate: degrees(g.R) });
  });
  return pdfResult(doc, `${stem(file.name)}_numarali.pdf`);
}

export async function crop(file, { mode = 'auto', top = 0, right = 0, bottom = 0, left = 0, padding = 5, pages = '' }) {
  const bytes = await readBytes(file);
  const doc = await openDoc(bytes);
  const view = mode === 'auto' ? await openView(bytes) : null;
  const list = targetPages(pages, doc.getPageCount());
  let changed = 0;
  for (let k = 0; k < list.length; k++) {
    const i = list[k];
    await progress('Kırpılıyor…', k, list.length);
    const page = doc.getPage(i);
    const g = geom(page);
    let r;
    if (mode === 'auto') {
      const { box } = await contentBox(await view.getPage(i + 1));
      if (!box) continue;
      const pad = (+padding || 0) * MM;
      r = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
    } else {
      r = [left * MM, top * MM, g.vw - right * MM, g.vh - bottom * MM];
    }
    r = [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(g.vw, r[2]), Math.min(g.vh, r[3])];
    if (r[2] - r[0] < 10 || r[3] - r[1] < 10) throw new Error('Kırpma sonrası sayfada alan kalmıyor; değerleri küçültün.');
    const u = g.rect(...r);
    page.setCropBox(u.x, u.y, u.width, u.height);
    changed++;
  }
  if (!changed) throw new Error('Kırpılacak içerik bulunamadı.');
  return pdfResult(doc, `${stem(file.name)}_kirpilmis.pdf`);
}

// ================================================================== sansürleme
function tcknOk(s) {
  const d = s.split('').map(Number);
  if (d.length !== 11 || d[0] === 0) return false;
  const odd = d[0] + d[2] + d[4] + d[6] + d[8], even = d[1] + d[3] + d[5] + d[7];
  return ((odd * 7 - even) % 10 + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}
function luhnOk(s) {
  const digits = s.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = +digits[digits.length - 1 - i];
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}
// Geriye bakış (lookbehind) eski Safari'de desteklenmediği için "(^|[^\d])" öneki kullanılır
const PRESETS = {
  email: [/(^|[^\w.+-])([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g, null],
  phone: [/(^|[^\d])((?:\+?90[\s-]?)?\(?0?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2})(?!\d)/g, null],
  tckn: [/(^|[^\d])([1-9]\d{10})(?!\d)/g, tcknOk],
  iban: [/(^|[^A-Za-z0-9])([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?)(?![A-Za-z0-9])/g, null],
  card: [/(^|[^\d])(\d(?:[ -]?\d){12,18})(?!\d)/g, luhnOk],
};
const escRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function redact(file, opts) {
  const terms = String(opts.terms || '').split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  const presets = Object.keys(PRESETS).filter((k) => opts[k] === true || opts[k] === 'true');
  if (!terms.length && !presets.length) throw new Error('Bir kelime yazın ya da en az bir seçenek işaretleyin.');
  const bytes = await readBytes(file);
  const doc = await openDoc(bytes);
  const view = await openView(bytes);
  const termRx = terms.map((t) => new RegExp(escRx(lowerKeepLength(t)).replace(/\s+/g, '\\s*'), 'g'));
  const hits = new Map();
  let total = 0;
  for (let i = 0; i < view.numPages; i++) {
    await progress('Metin aranıyor…', i, view.numPages);
    const page = await view.getPage(i + 1);
    const { items } = await pageItems(page, { fonts: false });
    const { text, map } = buildIndex(items);
    const low = lowerKeepLength(text);
    const rects = [];
    for (const rx of termRx) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(low))) { if (!m[0].length) { rx.lastIndex++; continue; } rects.push(...rangeRects(items, map, m.index, m.index + m[0].length, 1.5)); total++; }
    }
    const flat = text.replace(/\n/g, ' ');
    for (const k of presets) {
      const [rx, check] = PRESETS[k];
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(flat))) {
        const s = m.index + m[1].length, val = m[2];
        if (check && !check(val)) continue;
        rects.push(...rangeRects(items, map, s, s + val.length, 1.5));
        total++;
      }
    }
    if (rects.length) hits.set(i, rects);
  }
  if (!total) throw new Error('Belgede eşleşen metin bulunamadı. (Taranmış PDF ise önce OCR uygulayın.)');

  // Bulunan alanların olduğu sayfalar görüntüye çevrilir: alttaki metin gerçekten yok olur.
  const fill = opts.fill || '#000000';
  let k = 0;
  for (const [i, rects] of hits) {
    await progress('Sayfalar güvenli hale getiriliyor…', k++, hits.size);
    const vpage = await view.getPage(i + 1);
    const vp = vpage.getViewport({ scale: 1 });
    const s = scaleFor(vp.width, vp.height, 2.5);
    const c = await renderPage(vpage, s);
    const ctx = c.getContext('2d');
    ctx.fillStyle = fill;
    for (const r of rects) ctx.fillRect(r[0] * s, r[1] * s, (r[2] - r[0]) * s, (r[3] - r[1]) * s);
    const tmp = await newDoc();
    await addRasterPage(tmp, c, vp.width, vp.height, 0.9);
    c.width = c.height = 0;
    const [np] = await doc.copyPages(tmp, [0]);
    doc.removePage(i);
    doc.insertPage(i, np);
  }
  clearMeta(doc);
  return pdfResult(doc, `${stem(file.name)}_sansurlu.pdf`, `${total} alan sansürlendi, ${hits.size} sayfa güvenli görüntüye çevrildi`);
}

function clearMeta(doc) {
  const { PDFName } = window.PDFLib;
  try {
    const info = doc.getInfoDict();
    for (const key of info.keys()) info.delete(key);
  } catch { /* bilgi sözlüğü yok */ }
  try { doc.catalog.delete(PDFName.of('Metadata')); } catch { /* yok */ }
}

// ================================================================== sıkıştırma
function nameOf(obj) { return obj && obj.asString ? obj.asString() : obj && obj.encodedName ? obj.encodedName : String(obj || ''); }

function imageColor(ctx, dict) {
  const { PDFName, PDFArray } = window.PDFLib;
  const cs = dict.lookup(PDFName.of('ColorSpace'));
  if (!cs) return null;
  const nm = nameOf(cs);
  if (nm === '/DeviceRGB') return 3;
  if (nm === '/DeviceGray') return 1;
  if (cs instanceof PDFArray && nameOf(cs.lookup(0)) === '/ICCBased') {
    const s = cs.lookup(1);
    const n = s && s.dict ? s.dict.lookup(PDFName.of('N')) : null;
    const nn = n && n.asNumber ? n.asNumber() : 0;
    return nn === 3 || nn === 1 ? nn : null;
  }
  return null;
}

export async function compress(file, { level = 'medium' }) {
  const bytes = await readBytes(file);
  if (level === 'extreme') return rasterizeAll(bytes, file, 110, 0.6, 'sikistirilmis');
  const { PDFName, PDFRawStream, PDFArray } = await lib('PDFLib');
  const cfg = { low: [2600, 0.82, false], medium: [1800, 0.7, true], high: [1200, 0.55, true] }[level] || [1800, 0.7, true];
  const [maxDim, quality, doFlate] = cfg;
  const doc = await openDoc(bytes);
  const ctx = doc.context;
  const N = (s) => PDFName.of(s);
  const images = ctx.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && nameOf(o.dict.lookup(N('Subtype'))) === '/Image');
  let saved = 0, changed = 0;
  const pako = doFlate ? await lib('pako') : null;
  for (let i = 0; i < images.length; i++) {
    if (i % 3 === 0) await progress('Görseller optimize ediliyor…', i, images.length);
    const [ref, obj] = images[i];
    const d = obj.dict;
    try {
      if (d.lookup(N('ImageMask')) || d.lookup(N('Decode')) || d.lookup(N('Mask'))) continue;
      const w = d.lookup(N('Width')).asNumber(), h = d.lookup(N('Height')).asNumber();
      const bpc = d.lookup(N('BitsPerComponent'));
      const filter = d.lookup(N('Filter'));
      const filters = filter instanceof PDFArray ? filter.asArray().map(nameOf) : filter ? [nameOf(filter)] : [];
      const comps = imageColor(ctx, d);
      if (!comps || filters.length !== 1) continue;
      const old = obj.contents.length;
      if (old < 20000) continue;
      let source;
      if (filters[0] === '/DCTDecode') {
        source = await loadImageEl(new Blob([obj.contents], { type: 'image/jpeg' }));
      } else if (filters[0] === '/FlateDecode' && pako && bpc && bpc.asNumber() === 8 && !d.lookup(N('DecodeParms')) && w * h >= 60000) {
        const raw = pako.inflate(obj.contents);
        if (raw.length < w * h * comps) continue;
        const c0 = document.createElement('canvas'); c0.width = w; c0.height = h;
        const id = c0.getContext('2d').createImageData(w, h);
        for (let p = 0, q = 0; p < w * h; p++, q += comps) {
          const r = raw[q], g = comps === 3 ? raw[q + 1] : r, b = comps === 3 ? raw[q + 2] : r;
          id.data[p * 4] = r; id.data[p * 4 + 1] = g; id.data[p * 4 + 2] = b; id.data[p * 4 + 3] = 255;
        }
        c0.getContext('2d').putImageData(id, 0, 0);
        source = c0;
      } else continue;
      const sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
      const s = Math.min(1, maxDim / Math.max(sw, sh));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * s)); c.height = Math.max(1, Math.round(sh * s));
      const cx = c.getContext('2d');
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
      cx.drawImage(source, 0, 0, c.width, c.height);
      const blob = await canvasToBlob(c, 'image/jpeg', quality);
      c.width = c.height = 0;
      if (blob.size > old * 0.9) continue;
      const jpg = new Uint8Array(await blob.arrayBuffer());
      const entries = { Type: 'XObject', Subtype: 'Image', Width: Math.round(sw * s), Height: Math.round(sh * s), ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' };
      const smask = d.get(N('SMask'));
      if (smask) entries.SMask = smask;
      const ns = ctx.stream(jpg, entries);
      ctx.assign(ref, ns);
      saved += old - jpg.length;
      changed++;
    } catch { /* bu görseli atla */ }
  }
  busy(true, 'Kaydediliyor…');
  const out = await doc.save({ useObjectStreams: true });
  if (out.length >= bytes.length) return { blob: new Blob([bytes], { type: PDF_TYPE }), filename: `${stem(file.name)}_sikistirilmis.pdf`, info: 'dosya zaten optimize, küçültülemedi (Görüntüye çevirerek seçeneğini deneyebilirsiniz)', before: bytes.length };
  return { blob: new Blob([out], { type: PDF_TYPE }), filename: `${stem(file.name)}_sikistirilmis.pdf`, info: changed ? `${changed} görsel optimize edildi` : '', before: bytes.length };
}

async function rasterizeAll(bytes, file, dpi, quality, suffix) {
  const view = await openView(bytes);
  const out = await newDoc();
  for (let i = 0; i < view.numPages; i++) {
    await progress('Sayfalar işleniyor…', i, view.numPages);
    const page = await view.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const c = await renderPage(page, scaleFor(vp.width, vp.height, dpi / 72));
    await addRasterPage(out, c, vp.width, vp.height, quality);
    c.width = c.height = 0;
  }
  const res = await pdfResult(out, `${stem(file.name)}_${suffix}.pdf`, 'sayfalar görüntüye çevrildi, metin seçilemez');
  res.before = bytes.length;
  return res;
}

// ================================================================== dönüştürme
export async function toImages(file, { fmt = 'png', dpi = 150 }) {
  const view = await openView(file);
  const type = fmt === 'jpg' ? 'image/jpeg' : 'image/png';
  const entries = [];
  for (let i = 0; i < view.numPages; i++) {
    await progress('Görsellere dönüştürülüyor…', i, view.numPages);
    const page = await view.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const c = await renderPage(page, scaleFor(vp.width, vp.height, +dpi / 72));
    entries.push([`sayfa_${String(i + 1).padStart(3, '0')}.${fmt}`, await canvasToBlob(c, type, 0.9)]);
    c.width = c.height = 0;
  }
  if (entries.length === 1) return { blob: entries[0][1], filename: `${stem(file.name)}.${fmt}` };
  return zipResult(entries, `${stem(file.name)}_gorseller.zip`, `${entries.length} görsel`);
}

export async function imagesToPdf(files, { page_size = 'a4', margin = 20 }) {
  const out = await newDoc();
  const [A4w, A4h] = [595.28, 841.89];
  margin = +margin || 0;
  for (let i = 0; i < files.length; i++) {
    await progress('PDF oluşturuluyor…', i, files.length);
    const img = await embeddableImage(out, files[i]);
    if (page_size === 'a4') {
      const land = img.width > img.height;
      const W = land ? A4h : A4w, H = land ? A4w : A4h;
      const s = Math.min((W - 2 * margin) / img.width, (H - 2 * margin) / img.height);
      const w = img.width * s, h = img.height * s;
      out.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
    } else {
      const w = img.width * 0.75, h = img.height * 0.75;
      out.addPage([w + 2 * margin, h + 2 * margin]).drawImage(img, { x: margin, y: margin, width: w, height: h });
    }
  }
  return pdfResult(out, files.length === 1 ? `${stem(files[0].name)}.pdf` : 'gorseller.pdf');
}

export async function toText(file, { page_marks = true }) {
  const view = await openView(file);
  const marks = page_marks === true || page_marks === 'true';
  const parts = [];
  let any = false;
  for (let i = 0; i < view.numPages; i++) {
    await progress('Metin çıkarılıyor…', i, view.numPages);
    const { items } = await pageItems(await view.getPage(i + 1), { fonts: false });
    const t = plainText(items);
    if (t.trim()) any = true;
    parts.push((marks ? `===== Sayfa ${i + 1} =====\n` : '') + t);
  }
  if (!any) throw new Error('PDF’te metin bulunamadı. Taranmış bir belgeyse önce OCR uygulayın.');
  const text = '﻿' + parts.join(marks ? '\n\n' : '\n\f\n').replace(/\r?\n/g, '\r\n'); // BOM + CRLF: Windows Not Defteri uyumu
  return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), filename: `${stem(file.name)}.txt` };
}

// ---------------------------------------------------------------- PDF → Excel
const NUM_EN = /^-?\d+(\.\d+)?$/;
const NUM_TR = /^-?\d{1,3}(\.\d{3})+(,\d+)?$|^-?\d+,\d+$/;
function cellValue(v) {
  v = String(v).replace(/\s+/g, ' ').trim();
  const t = v.replace(/^[₺$€]\s?|\s?(TL|₺)$/g, '');
  if (NUM_EN.test(t) && !(t.replace('-', '').length > 1 && t.replace('-', '').startsWith('0') && !t.includes('.'))) return +t;
  if (NUM_TR.test(t)) return +t.replace(/\./g, '').replace(',', '.');
  return v;
}

function lineCells(line) {
  const cells = [];
  for (const it of line.items) {
    // Tek parça içinde 2+ boşluk varsa ayrı hücrelere böl
    const parts = it.str.split(/(\s{2,}|\t)/);
    let off = 0;
    const total = it.str.length || 1;
    for (const p of parts) {
      const x = it.x + (off / total) * it.width;
      off += p.length;
      if (!p.trim() || /^\s+$/.test(p)) continue;
      const x1 = it.x + (off / total) * it.width;
      const last = cells[cells.length - 1];
      if (last && x - last.x1 < it.size * 0.8) { last.text += (x - last.x1 > it.size * 0.15 ? ' ' : '') + p.trim(); last.x1 = x1; } else cells.push({ x0: x, x1, text: p.trim() });
    }
  }
  return cells;
}

export async function toExcel(file) {
  const XLSX = await lib('XLSX');
  const view = await openView(file);
  const wb = XLSX.utils.book_new();
  let any = false;
  for (let i = 0; i < view.numPages; i++) {
    await progress('Tablolar Excel’e aktarılıyor…', i, view.numPages);
    const { items } = await pageItems(await view.getPage(i + 1), { fonts: false });
    const lines = groupLines(items, { splitGap: Infinity });
    const rows = lines.map(lineCells).filter((r) => r.length);
    if (!rows.length) continue;
    any = true;
    // Sütun başlangıçlarını kümele
    const xs = rows.flat().map((c) => c.x0).sort((a, b) => a - b);
    const anchors = [];
    for (const x of xs) { const a = anchors[anchors.length - 1]; if (a && x - a.max <= 10) { a.max = x; a.sum += x; a.n++; } else anchors.push({ min: x, max: x, sum: x, n: 1 }); }
    const centers = anchors.map((a) => a.sum / a.n);
    const aoa = rows.map((r) => {
      const row = [];
      for (const c of r) {
        let best = 0;
        for (let k = 1; k < centers.length; k++) if (Math.abs(centers[k] - c.x0) < Math.abs(centers[best] - c.x0)) best = k;
        row[best] = row[best] != null ? `${row[best]} ${c.text}` : c.text;
      }
      return Array.from(row, (v) => (v == null ? null : cellValue(v)));
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = centers.map((_, k) => ({ wch: Math.min(60, Math.max(8, ...aoa.map((r) => String(r[k] ?? '').length + 2))) }));
    XLSX.utils.book_append_sheet(wb, ws, `Sayfa ${i + 1}`);
  }
  if (!any) throw new Error('PDF’te metin bulunamadı. Taranmış bir belgeyse önce OCR uygulayın.');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  return { blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename: `${stem(file.name)}.xlsx` };
}

// ---------------------------------------------------------------- PDF → Word
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');
const FONT_NAMES = { sans: 'Arial', serif: 'Times New Roman', mono: 'Courier New' };
const twip = (pt) => Math.round(pt * 20);
const emu = (pt) => Math.round(pt * 12700);

function docxImage(rid, id, wPt, hPt) {
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu(wPt)}" cy="${emu(hPt)}"/><wp:docPr id="${id}" name="Sayfa ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="sayfa${id}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(wPt)}" cy="${emu(hPt)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

function paragraphs(lines) {
  const paras = [];
  let cur = null;
  const right = Math.max(...lines.map((l) => l.bbox[2]));
  for (const l of lines) {
    const prev = cur && cur.lines[cur.lines.length - 1];
    // Önceki satır sağ kenara kadar uzanıyorsa (kelime kaydırması) aynı paragraftır; kısa satırlar ayrı kalır
    const join = prev && Math.abs(l.size - prev.size) < 1.2 && l.bold === prev.bold && l.bbox[1] - prev.bbox[3] < prev.size * 0.75 && l.bbox[1] >= prev.bbox[1]
      && Math.abs(l.x - cur.x) < prev.size * 4 && prev.bbox[2] > right - prev.size * 6;
    if (join) cur.lines.push(l); else { cur = { x: l.x, lines: [l], top: l.bbox[1] }; paras.push(cur); }
  }
  return paras;
}

export async function toDocx(file, { mode = 'text' }) {
  const JSZip = await lib('JSZip');
  const view = await openView(file);
  const zip = new JSZip();
  const body = [];
  const rels = [];
  const p1 = (await view.getPage(1)).getViewport({ scale: 1 });
  const pageW = p1.width, pageH = p1.height;
  let marginL = 56, marginT = 56;
  const allLines = [];
  if (mode === 'text') {
    for (let i = 0; i < view.numPages; i++) {
      await progress('Metin okunuyor…', i, view.numPages);
      const page = await view.getPage(i + 1);
      const { items } = await pageItems(page);
      allLines.push(groupLines(items));
    }
    const xs = allLines.flat().map((l) => l.x);
    if (xs.length) marginL = Math.max(28, Math.min(90, Math.min(...xs)));
    const ys = allLines.map((ls) => (ls.length ? ls[0].bbox[1] : 999));
    marginT = Math.max(28, Math.min(90, Math.min(...ys)));
  }
  let imgId = 0;
  for (let i = 0; i < view.numPages; i++) {
    if (i > 0) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    const lines = mode === 'text' ? allLines[i] : [];
    if (mode === 'text' && lines.length) {
      let lastBottom = marginT;
      for (const p of paragraphs(lines)) {
        const l0 = p.lines[0];
        const text = p.lines.map((l) => l.text).reduce((acc, t) => (acc.endsWith('-') ? acc.slice(0, -1) + t : acc ? acc + ' ' + t : t), '');
        const before = Math.max(0, Math.min(400, twip(p.top - lastBottom)));
        lastBottom = p.lines[p.lines.length - 1].bbox[3];
        const indent = Math.max(0, twip(l0.x - marginL));
        const sz = Math.max(2, Math.round(l0.size * 2));
        const font = FONT_NAMES[l0.family] || 'Arial';
        body.push(`<w:p><w:pPr><w:spacing w:before="${before}" w:after="0" w:line="${Math.round(l0.size * 1.15 * 20)}" w:lineRule="atLeast"/>${indent ? `<w:ind w:left="${indent}"/>` : ''}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${l0.bold ? '<w:b/>' : ''}${l0.italic ? '<w:i/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`);
      }
    } else {
      // Birebir görünüm ya da metni olmayan (taranmış) sayfa: sayfa görseli
      await progress('Sayfalar ekleniyor…', i, view.numPages);
      const page = await view.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 });
      const c = await renderPage(page, scaleFor(vp.width, vp.height, 2));
      const blob = await canvasToBlob(c, 'image/jpeg', 0.85);
      c.width = c.height = 0;
      imgId++;
      zip.file(`word/media/image${imgId}.jpeg`, blob);
      rels.push(`<Relationship Id="rIdImg${imgId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${imgId}.jpeg"/>`);
      const availW = mode === 'text' ? pageW - 2 * marginL : vp.width;
      const s = Math.min(1, availW / vp.width, (mode === 'text' ? pageH - 2 * marginT : vp.height) / vp.height);
      body.push(docxImage(`rIdImg${imgId}`, imgId, vp.width * s - 1, vp.height * s - 1));
    }
  }
  const mL = mode === 'text' ? marginL : 0, mT = mode === 'text' ? marginT : 0;
  const sect = `<w:sectPr><w:pgSz w:w="${twip(pageW)}" w:h="${twip(pageH)}"${pageW > pageH ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${twip(mT)}" w:right="${twip(mL)}" w:bottom="${twip(mT)}" w:left="${twip(mL)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels.join('')}</Relationships>`);
  zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="22"/><w:lang w:val="tr-TR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join('')}${sect}</w:body></w:document>`);
  busy(true, 'Word dosyası oluşturuluyor…');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  return { blob, filename: `${stem(file.name)}.docx` };
}

// ---------------------------------------------------------------- PDF → PowerPoint
export async function toPptx(file, { mode = 'editable' }) {
  const PptxGenJS = await lib('PptxGenJS');
  const view = await openView(file);
  const pptx = new PptxGenJS();
  const first = (await view.getPage(1)).getViewport({ scale: 1 });
  const W = first.width / 72, H = first.height / 72;
  pptx.defineLayout({ name: 'PDF', width: W, height: H });
  pptx.layout = 'PDF';
  const toData = async (c) => { const b = await canvasToBlob(c, 'image/jpeg', 0.88); return 'image/jpeg;base64,' + (await blobToBase64(b)); };
  for (let i = 0; i < view.numPages; i++) {
    await progress('Slaytlar oluşturuluyor…', i, view.numPages);
    const page = await view.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const sx = W / (vp.width / 72), sy = H / (vp.height / 72);
    const slide = pptx.addSlide();
    const scale = scaleFor(vp.width, vp.height, 2);
    if (mode === 'editable') {
      const { items } = await pageItems(page);
      const lines = groupLines(items);
      const full = await renderPage(page, scale);
      const bg = lines.length ? await renderPage(page, scale, { noText: true }) : full;
      slide.addImage({ data: await toData(bg), x: 0, y: 0, w: W, h: H });
      for (const l of lines) {
        const col = sampleColors(full, l.bbox, scale);
        slide.addText(l.text, {
          x: (l.bbox[0] / 72) * sx, y: (l.bbox[1] / 72) * sy, w: Math.max(0.2, ((l.bbox[2] - l.bbox[0]) / 72) * sx * 1.08), h: ((l.bbox[3] - l.bbox[1]) / 72) * sy,
          fontSize: Math.max(4, Math.round(l.size * Math.min(sx, sy) * 10) / 10), fontFace: FONT_NAMES[l.family] || 'Arial',
          bold: l.bold, italic: l.italic, color: ((col && col.ink) || '#000000').slice(1), margin: 0, valign: 'top', fit: 'none', wrap: false,
        });
      }
      full.width = full.height = 0; bg.width = bg.height = 0;
    } else {
      const c = await renderPage(page, scale);
      slide.addImage({ data: await toData(c), x: 0, y: 0, w: W, h: H });
      c.width = c.height = 0;
    }
  }
  busy(true, 'PowerPoint dosyası oluşturuluyor…');
  const blob = await pptx.write({ outputType: 'blob' });
  return { blob, filename: `${stem(file.name)}.pptx` };
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// ---------------------------------------------------------------- görselleri çıkar
export async function extractImages(file, { min_px = 50 }) {
  const view = await openView(file);
  const OPS = pdfjsLib.OPS;
  const seen = new Set();
  const entries = [];
  min_px = +min_px || 0;
  const getObj = (page, id) => new Promise((resolve) => {
    const store = id.startsWith('g_') ? page.commonObjs : page.objs;
    let done = false;
    const t = setTimeout(() => { if (!done) resolve(null); }, 15000);
    try { store.get(id, (o) => { done = true; clearTimeout(t); resolve(o); }); } catch { resolve(null); }
  });
  for (let i = 0; i < view.numPages; i++) {
    await progress('Görseller çıkarılıyor…', i, view.numPages);
    const page = await view.getPage(i + 1);
    const ops = await page.getOperatorList();
    let k = 0;
    for (let j = 0; j < ops.fnArray.length; j++) {
      const fn = ops.fnArray[j];
      let img = null;
      if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) {
        const id = ops.argsArray[j][0];
        if (seen.has(id)) continue;
        seen.add(id);
        img = await getObj(page, id);
      } else if (fn === OPS.paintInlineImageXObject) {
        img = ops.argsArray[j][0];
      } else continue;
      if (!img || Math.min(img.width, img.height) < min_px) continue;
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d');
      let alpha = false;
      if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0);
      else if (img.data) {
        const id = ctx.createImageData(img.width, img.height);
        const src = img.data, n = img.width * img.height;
        if (src.length >= n * 4) { id.data.set(src.subarray(0, n * 4)); alpha = true; } else if (src.length >= n * 3) { for (let p = 0; p < n; p++) { id.data[p * 4] = src[p * 3]; id.data[p * 4 + 1] = src[p * 3 + 1]; id.data[p * 4 + 2] = src[p * 3 + 2]; id.data[p * 4 + 3] = 255; } } else {
          // 1 bit siyah-beyaz
          const rowBytes = (img.width + 7) >> 3;
          for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
            const v = (src[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
            const p = (y * img.width + x) * 4;
            id.data[p] = id.data[p + 1] = id.data[p + 2] = v; id.data[p + 3] = 255;
          }
        }
        ctx.putImageData(id, 0, 0);
      } else continue;
      const photo = !alpha && img.width * img.height > 250000;
      k++;
      entries.push([`sayfa_${String(i + 1).padStart(3, '0')}_gorsel_${String(k).padStart(2, '0')}.${photo ? 'jpg' : 'png'}`, await canvasToBlob(c, photo ? 'image/jpeg' : 'image/png', 0.92)]);
      c.width = c.height = 0;
    }
  }
  if (!entries.length) throw new Error('PDF’te çıkarılabilecek görsel bulunamadı.');
  return zipResult(entries, `${stem(file.name)}_icindeki_gorseller.zip`, `${entries.length} görsel çıkarıldı`);
}

// ================================================================== güvenlik & bakım
export async function encrypt(file, { password }) {
  const doc = await openDoc(file);
  busy(true, 'Şifreleniyor (AES-256)…');
  await doc.encrypt({ userPassword: password, ownerPassword: password, permissions: { printing: 'highResolution', copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: false, modifying: false } });
  return pdfResult(doc, `${stem(file.name)}_sifreli.pdf`);
}

export async function decrypt(file, { password = '' }) {
  const doc = await openDoc(file, { password });
  return pdfResult(doc, `${stem(file.name)}_sifresiz.pdf`);
}

export async function flatten(file) {
  const L = await lib('PDFLib');
  const { PDFName, PDFDict, PDFArray, PDFStream, PDFRef } = L;
  const doc = await openDoc(file);
  let count = 0;
  // 1) Form alanları
  try {
    const form = doc.getForm();
    const fields = form.getFields();
    if (fields.length) {
      try { form.updateFieldAppearances(await embedFont(doc, 'sans')); } catch { /* mevcut görünümü kullan */ }
      form.flatten({ updateFieldAppearances: false });
      count += fields.length;
    }
  } catch { /* form yok ya da okunamadı */ }
  // 2) Diğer notlar (vurgu, damga, serbest metin, çizim…): görünüm akışları sayfaya gömülür
  const N = (s) => PDFName.of(s);
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots || !(annots instanceof PDFArray)) continue;
    const keep = [];
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      const a = doc.context.lookup(ref);
      if (!(a instanceof PDFDict)) continue;
      const sub = nameOf(a.lookup(N('Subtype')));
      const flags = (a.lookup(N('F')) && a.lookup(N('F')).asNumber()) || 0;
      if (sub === '/Link' || sub === '/Widget') { keep.push(ref); continue; }
      if (sub === '/Popup' || flags & 2) continue; // gizli notlar ve açılır pencereler atılır
      const ap = a.lookup(N('AP'));
      let nRef = ap instanceof PDFDict ? ap.get(N('N')) : null;
      let nObj = nRef ? doc.context.lookup(nRef) : null;
      if (nObj instanceof PDFDict && !(nObj instanceof PDFStream)) { const as = a.get(N('AS')); nRef = as ? nObj.get(as) : null; nObj = nRef ? doc.context.lookup(nRef) : null; }
      if (!(nObj instanceof PDFStream)) { keep.push(ref); continue; }
      if (!(nRef instanceof PDFRef)) nRef = doc.context.register(nObj);
      nObj.dict.set(N('Type'), N('XObject'));
      nObj.dict.set(N('Subtype'), N('Form'));
      const rect = a.lookup(N('Rect')).asArray().map((v) => v.asNumber());
      const bb = nObj.dict.lookup(N('BBox'));
      const bbox = bb ? bb.asArray().map((v) => v.asNumber()) : [0, 0, rect[2] - rect[0], rect[3] - rect[1]];
      const mtx = nObj.dict.lookup(N('Matrix'));
      const m = mtx ? mtx.asArray().map((v) => v.asNumber()) : [1, 0, 0, 1, 0, 0];
      const pts = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const bx0 = Math.min(...pts.map((p) => p[0])), bx1 = Math.max(...pts.map((p) => p[0]));
      const by0 = Math.min(...pts.map((p) => p[1])), by1 = Math.max(...pts.map((p) => p[1]));
      const rx0 = Math.min(rect[0], rect[2]), ry0 = Math.min(rect[1], rect[3]);
      const sx = bx1 - bx0 ? Math.abs(rect[2] - rect[0]) / (bx1 - bx0) : 1, sy = by1 - by0 ? Math.abs(rect[3] - rect[1]) / (by1 - by0) : 1;
      const name = page.node.newXObject('Duz', nRef);
      page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(sx, 0, 0, sy, rx0 - bx0 * sx, ry0 - by0 * sy), L.drawObject(name), L.popGraphicsState());
      count++;
    }
    if (keep.length) page.node.set(N('Annots'), doc.context.obj(keep)); else page.node.delete(N('Annots'));
  }
  if (!count) throw new Error('Bu PDF’te düzleştirilecek form alanı veya not bulunamadı.');
  try { doc.catalog.delete(PDFName.of('AcroForm')); } catch { /* yok */ }
  return pdfResult(doc, `${stem(file.name)}_duzlestirilmis.pdf`, `${count} öğe düzleştirildi`);
}

export async function repair(file) {
  const bytes = await readBytes(file);
  try {
    const src = await openDoc(bytes);
    const out = await newDoc();
    (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
    for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator']) { try { const v = src['get' + k](); if (v) out['set' + k](Array.isArray(v) ? v.join(', ') : v); } catch { /* yok */ } }
    return pdfResult(out, `${stem(file.name)}_onarilmis.pdf`, 'belge yapısı yeniden oluşturuldu');
  } catch (e) {
    if (/şifreli/.test(e.message)) throw e;
    // pdf.js daha toleranslı: sayfalar görüntü olarak kurtarılır
    let res;
    try { res = await rasterizeAll(bytes, file, 150, 0.85, 'onarilmis'); } catch { throw new Error('Dosya onarılamayacak kadar bozuk ya da PDF değil.'); }
    res.info = 'sayfalar görüntü olarak kurtarıldı';
    return res;
  }
}

// ---------------------------------------------------------------- bilgi & meta veri
export async function info(file) {
  const { PDFName, PDFDict, PDFRawStream, PDFStream } = await lib('PDFLib');
  const bytes = await readBytes(file);
  const view = await openView(bytes);
  const meta = await view.getMetadata().catch(() => ({ info: {} }));
  const doc = await openDoc(bytes);
  const sizes = {};
  for (let i = 0; i < view.numPages; i++) {
    const vp = (await view.getPage(i + 1)).getViewport({ scale: 1 });
    const key = `${Math.round(vp.width / MM)} × ${Math.round(vp.height / MM)} mm`;
    sizes[key] = (sizes[key] || 0) + 1;
  }
  const fonts = new Set();
  let images = 0;
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    const d = o instanceof PDFDict ? o : o instanceof PDFStream || o instanceof PDFRawStream ? o.dict : null;
    if (!d) continue;
    const type = nameOf(d.lookup(PDFName.of('Type'))), sub = nameOf(d.lookup(PDFName.of('Subtype')));
    if (type === '/Font' && sub !== '/Type0' && d.lookup(PDFName.of('BaseFont'))) fonts.add(nameOf(d.lookup(PDFName.of('BaseFont'))).replace(/^\//, '').replace(/^[A-Z]{6}\+/, '').replace(/#20/g, ' '));
    if (sub === '/Image') images++;
  }
  let hasText = false;
  for (let i = 0; i < Math.min(view.numPages, 15) && !hasText; i++) hasText = (await (await view.getPage(i + 1)).getTextContent()).items.some((it) => it.str && it.str.trim());
  let formFields = 0, annots = 0;
  try { formFields = doc.getForm().getFields().length; } catch { /* yok */ }
  for (const p of doc.getPages()) { const a = p.node.Annots(); annots += a ? a.size() : 0; }
  const I = meta.info || {};
  const get = (k) => { const v = I[k]; return typeof v === 'string' ? v : ''; };
  return {
    meta: { title: get('Title'), author: get('Author'), subject: get('Subject'), keywords: get('Keywords'), creator: get('Creator'), producer: get('Producer') },
    created: get('CreationDate'), modified: get('ModDate'), pages: view.numPages, version: I.PDFFormatVersion || '',
    encrypted: !!I.IsEncrypted || doc.isEncrypted, page_sizes: sizes, fonts: [...fonts].sort().slice(0, 60), images, has_text: hasText,
    form_fields: formFields, annotations: annots - formFields > 0 ? annots - formFields : annots, size: bytes.length,
  };
}

export async function setMetadata(file, { meta = {}, clear = false }) {
  const doc = await openDoc(file);
  if (clear) {
    clearMeta(doc);
  } else {
    if ('title' in meta) doc.setTitle(meta.title || '');
    if ('author' in meta) doc.setAuthor(meta.author || '');
    if ('subject' in meta) doc.setSubject(meta.subject || '');
    if ('keywords' in meta) doc.setKeywords(String(meta.keywords || '').split(/\s*[,;]\s*/).filter(Boolean));
    if ('creator' in meta) doc.setCreator(meta.creator || '');
    if ('producer' in meta) doc.setProducer(meta.producer || '');
    doc.setModificationDate(new Date());
  }
  return pdfResult(doc, `${stem(file.name)}${clear ? '_temiz' : ''}.pdf`, clear ? 'tüm meta veriler silindi' : 'meta veriler güncellendi');
}

// ================================================================== OCR (metin tanıma)
let ocrWorker = null, ocrLang = '';
async function getOcrWorker(lang) {
  const Tesseract = await lib('Tesseract');
  if (ocrWorker && ocrLang === lang) return ocrWorker;
  if (ocrWorker) { try { await ocrWorker.terminate(); } catch { /* yok */ } }
  busy(true, 'Metin tanıma motoru yükleniyor… (ilk seferde biraz sürebilir)');
  ocrWorker = await Tesseract.createWorker(lang.split('+'), 1, {
    workerPath: VENDOR + 'tesseract/worker.min.js',
    corePath: VENDOR + 'tesseract/',
    langPath: VENDOR + 'tessdata',
    gzip: false,
    workerBlobURL: false,
  });
  ocrLang = lang;
  return ocrWorker;
}

export async function ocr(file, { lang = 'tur+eng', skip_text = true }) {
  const { degrees } = await lib('PDFLib');
  const bytes = await readBytes(file);
  const view = await openView(bytes);
  const doc = await openDoc(bytes);
  const font = await embedFont(doc, 'sans');
  const worker = await getOcrWorker(lang);
  const skip = skip_text === true || skip_text === 'true';
  let words = 0, done = 0;
  for (let i = 0; i < view.numPages; i++) {
    await progress('Metin tanınıyor…', i, view.numPages);
    const vpage = await view.getPage(i + 1);
    if (skip) {
      const tc = await vpage.getTextContent();
      if (tc.items.filter((it) => it.str && it.str.trim()).length > 3) continue;
    }
    const vp = vpage.getViewport({ scale: 1 });
    const s = Math.min(300 / 72, Math.sqrt(9e6 / (vp.width * vp.height))); // ~300 DPI, en fazla 9 MP
    const c = await renderPage(vpage, s);
    const { data } = await worker.recognize(c);
    c.width = c.height = 0;
    const page = doc.getPage(i);
    const g = geom(page);
    for (const w of data.words || []) {
      const text = safeText(font, (w.text || '').trim());
      if (!text || w.confidence < 20) continue;
      const x0 = w.bbox.x0 / s, x1 = w.bbox.x1 / s, y1 = w.bbox.y1 / s, hgt = (w.bbox.y1 - w.bbox.y0) / s;
      const base = w.baseline && w.baseline.y0 ? w.baseline.y0 / s : y1 - hgt * 0.2;
      const unit = font.widthOfTextAtSize(text, 1) || 1;
      const size = Math.max(hgt * 0.5, Math.min(hgt * 2, (x1 - x0) / unit));
      const [x, y] = g.pt(x0, Math.min(base, y1));
      page.drawText(text, { x, y, size, font, opacity: 0, rotate: degrees(g.R) });
      words++;
    }
    done++;
  }
  if (!done) throw new Error('Tüm sayfalarda zaten seçilebilir metin var. Yine de uygulamak için “Metni olan sayfaları atla” seçeneğini kapatın.');
  if (!words) throw new Error('Belgede tanınabilir yazı bulunamadı.');
  return pdfResult(doc, `${stem(file.name)}_ocr.pdf`, `${done} sayfada ${words} kelime tanındı`);
}

// ================================================================== Office / metin → PDF
export async function textToPdf(file) {
  const doc = await newDoc();
  const font = await embedFont(doc, 'mono');
  let text = await file.text();
  text = text.replace(/^﻿/, '').replace(/\t/g, '    ').replace(/\r\n?/g, '\n');
  const size = 10, lh = size * 1.35, W = 595.28, H = 841.89, m = 50;
  const maxW = W - 2 * m;
  let page = null, y = 0;
  const newPage = () => { page = doc.addPage([W, H]); y = H - m - size; };
  newPage();
  for (const raw of text.split('\n')) {
    let line = safeText(font, raw);
    do {
      let cut = line.length;
      while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > maxW) cut = Math.floor(cut * 0.9);
      while (cut < line.length && font.widthOfTextAtSize(line.slice(0, cut + 1), size) <= maxW) cut++;
      const sp = line.lastIndexOf(' ', cut);
      if (cut < line.length && sp > cut * 0.6) cut = sp + 1;
      if (y < m) newPage();
      if (line.slice(0, cut).trim()) page.drawText(line.slice(0, cut), { x: m, y, size, font });
      y -= lh;
      line = line.slice(cut);
    } while (line.length);
  }
  return pdfResult(doc, `${stem(file.name)}.pdf`);
}

export { geom, embedFont, openDoc, openView, hexColor, safeText, pdfResult };
