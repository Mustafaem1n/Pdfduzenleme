// PDF metin katmanını tarayıcıda okur: satırlar, yazı tipi, kalınlık, konum.
// Tüm koordinatlar "görsel" koordinatlardır: sayfanın ekranda göründüğü hali, sol üst köşe (0,0), birim pt.
import { pdfjsLib } from './util.js';

const SERIF_RX = /times|serif|roman|georgia|garamond|cambria|minion|book|palatino|baskerville|caslon/;
const MONO_RX = /courier|mono|consol|menlo|typewriter|code/;

function fontInfo(page, styles, fontName, cache) {
  if (cache[fontName]) return cache[fontName];
  let f = null;
  try { if (page.commonObjs.has(fontName)) f = page.commonObjs.get(fontName); } catch { f = null; }
  const st = styles[fontName] || {};
  const name = String((f && f.name) || '').toLowerCase();
  const fallback = String((f && f.fallbackName) || st.fontFamily || '').toLowerCase();
  let family = 'sans';
  if (MONO_RX.test(name) || fallback === 'monospace') family = 'mono';
  else if ((SERIF_RX.test(name) && !/sans/.test(name)) || (!name && fallback === 'serif') || (fallback === 'serif' && !/sans|arial|helvet|verdana|tahoma|calibri/.test(name))) family = 'serif';
  const info = {
    family,
    bold: !!(f && (f.bold || f.black)) || /bold|black|heavy|semibold|demi/.test(name),
    italic: !!(f && f.italic) || /italic|oblique/.test(name),
    ascent: st.ascent || 0.9,
    descent: st.descent || -0.22,
    css: st.fontFamily || 'sans-serif',
  };
  cache[fontName] = info;
  return info;
}

/** Sayfadaki metin parçalarını görsel koordinatlara çevirir */
export async function pageItems(page, { fonts = true } = {}) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  if (fonts) { try { await page.getOperatorList(); } catch { /* yazı tipi bilgisi olmadan da devam */ } }
  const cache = {};
  const items = [];
  for (const it of tc.items) {
    if (it.str == null) continue; // işaretli içerik
    const tx = pdfjsLib.Util.transform(vp.transform, it.transform);
    const [a, b, c, d] = tx;
    const size = Math.hypot(c, d) || Math.hypot(a, b) || 1;
    const dirLen = Math.hypot(a, b) || 1;
    const fi = fontInfo(page, tc.styles, it.fontName, cache);
    items.push({
      str: it.str, hasEOL: !!it.hasEOL, x: tx[4], y: tx[5], size,
      width: it.width * vp.scale, dir: [a / dirLen, b / dirLen], up: [c / size, d / size],
      horizontal: Math.abs(b) < 0.05 * Math.abs(a) && a > 0, ...fi,
    });
  }
  return { width: vp.width, height: vp.height, rotation: vp.rotation, items };
}

/**
 * Metni satırlara ayırır.
 * splitGap: bir satır içinde bu kadar (yazı boyutunun katı) boşluk varsa ayrı satır sayılır (sütunlar için).
 */
export function groupLines(items, { splitGap = 2.2 } = {}) {
  const hz = items.filter((i) => i.horizontal && i.str.length);
  hz.sort((p, q) => p.y - q.y || p.x - q.x);
  const rows = [];
  for (const it of hz) {
    const row = rows.length ? rows[rows.length - 1] : null;
    if (row && Math.abs(it.y - row.y) <= Math.max(1, 0.35 * Math.min(it.size, row.size))) row.items.push(it);
    else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  const lines = [];
  for (const row of rows) {
    row.items.sort((p, q) => p.x - q.x);
    let cur = null;
    for (const it of row.items) {
      const end = cur ? cur.x1 : 0;
      const gap = cur ? it.x - end : 0;
      if (cur && gap < Math.max(it.size, cur.size) * splitGap) {
        if (!it.str.trim()) { cur.pendingSpace = true; cur.spaceEnd = Math.max(cur.spaceEnd || 0, it.x + it.width); continue; }
        if ((cur.pendingSpace || gap > it.size * 0.15) && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
        cur.pendingSpace = false; cur.spaceEnd = 0;
        cur.text += it.str;
        cur.x1 = Math.max(cur.x1, it.x + it.width);
        cur.size = Math.max(cur.size, it.size);
        cur.items.push(it);
      } else {
        if (!it.str.trim()) continue;
        cur = { text: it.str, x0: it.x, x1: it.x + it.width, size: it.size, items: [it] };
        lines.push(cur);
      }
    }
  }
  return lines.map((l) => {
    const text = l.text.replace(/ /g, ' ').replace(/\s+$/, '');
    const main = l.items.reduce((m, i) => (i.str.trim().length > m.str.trim().length ? i : m), l.items[0]);
    const size = Math.max(...l.items.map((i) => i.size));
    const baseline = l.items[0].y;
    return {
      text, x: l.x0, baseline, size, family: main.family, bold: main.bold, italic: main.italic, css: main.css,
      bbox: [l.x0, baseline - main.ascent * size, l.x1, baseline - main.descent * size].map((v) => Math.round(v * 100) / 100),
      items: l.items,
    };
  }).filter((l) => l.text.trim());
}

/** Okuma sırasına göre düz metin (içerik akışı sırası; çok sütunlu belgelerde en doğru sonuç) */
export function plainText(items) {
  let out = '';
  let prev = null;
  for (const it of items) {
    if (prev && !prev.hasEOL && it.str && out && !/\s$/.test(out)) {
      const sameLine = Math.abs(it.y - prev.y) < prev.size * 0.5;
      if (!sameLine) out += '\n';
      else if (it.x - (prev.x + prev.width) > prev.size * 0.15 && !/^\s/.test(it.str)) out += ' ';
    }
    out += it.str;
    if (it.hasEOL) out += '\n';
    if (it.str || it.hasEOL) prev = it;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ------------------------------------------------------------------ arama (sansürleme için)
let measureCtx = null;
function measure(str, css) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = `100px ${css}`;
  return measureCtx.measureText(str).width;
}

/** Metin parçalarını tek bir dizeye birleştirir; her karakterin hangi parçadan geldiği tutulur. */
export function buildIndex(items) {
  let text = '';
  const map = [];
  let prev = null;
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (!it.str) { if (it.hasEOL) { text += '\n'; map.push(null); } continue; }
    if (prev) {
      const sameLine = Math.abs((it.y - prev.y) * prev.up[1] + (it.x - prev.x) * prev.up[0]) < prev.size * 0.5;
      const endX = prev.x + prev.dir[0] * prev.width, endY = prev.y + prev.dir[1] * prev.width;
      const gap = Math.hypot(it.x - endX, it.y - endY);
      if (!sameLine && !prev.hasEOL) { text += '\n'; map.push(null); } else if (sameLine && gap > prev.size * 0.15 && !/\s$/.test(prev.str) && !/^\s/.test(it.str)) { text += ' '; map.push(null); }
    }
    for (let i = 0; i < it.str.length; i++) { text += it.str[i]; map.push([k, i]); }
    if (it.hasEOL) { text += '\n'; map.push(null); }
    prev = it;
  }
  return { text, map };
}

/** İndeks aralığını (birden fazla parçaya yayılabilir) görsel dikdörtgenlere çevirir */
export function rangeRects(items, map, start, end, pad = 1) {
  const byItem = new Map();
  for (let i = start; i < end; i++) {
    const m = map[i];
    if (!m) continue;
    const r = byItem.get(m[0]) || [m[1], m[1] + 1];
    r[0] = Math.min(r[0], m[1]); r[1] = Math.max(r[1], m[1] + 1);
    byItem.set(m[0], r);
  }
  const rects = [];
  for (const [k, [i0, i1]] of byItem) {
    const it = items[k];
    const total = measure(it.str, it.css) || 1;
    const f0 = measure(it.str.slice(0, i0), it.css) / total;
    const f1 = measure(it.str.slice(0, i1), it.css) / total;
    const sx = it.x + it.dir[0] * it.width * f0, sy = it.y + it.dir[1] * it.width * f0;
    const ex = it.x + it.dir[0] * it.width * f1, ey = it.y + it.dir[1] * it.width * f1;
    const asc = it.ascent * it.size, desc = -it.descent * it.size;
    const pts = [];
    for (const [px, py] of [[sx, sy], [ex, ey]]) {
      pts.push([px + it.up[0] * asc, py + it.up[1] * asc], [px - it.up[0] * desc, py - it.up[1] * desc]);
    }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    // Karakter genişlikleri tahmini olduğundan yatayda yazı boyutuna göre ek pay bırakılır (sızıntıyı önler)
    const px = pad + it.size * 0.35;
    rects.push([Math.min(...xs) - px, Math.min(...ys) - pad, Math.max(...xs) + px, Math.max(...ys) + pad]);
  }
  return rects;
}

/** Karakter karakter küçük harfe çevirir (uzunluk korunur, Türkçe İ/ı doğru işlenir) */
export function lowerKeepLength(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) out += s[i].toLocaleLowerCase('tr').charAt(0) || s[i];
  return out;
}

// ------------------------------------------------------------------ renk örnekleme
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/**
 * Tuvalin bir bölgesindeki zemin rengini (en sık renk) ve yazı rengini (zeminden en farklı renk) bulur.
 * rect: görsel pt; scale: tuval pikseli / pt
 */
export function sampleColors(canvas, rect, scale) {
  try {
    const x0 = Math.max(0, Math.floor(rect[0] * scale)), y0 = Math.max(0, Math.floor(rect[1] * scale));
    const x1 = Math.min(canvas.width, Math.ceil(rect[2] * scale)), y1 = Math.min(canvas.height, Math.ceil(rect[3] * scale));
    const w = x1 - x0, hh = y1 - y0;
    if (w <= 0 || hh <= 0) return null;
    const { data } = canvas.getContext('2d').getImageData(x0, y0, w, hh);
    const counts = new Map();
    for (let i = 0; i < data.length; i += 4) {
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    let bgKey = 0, best = -1;
    for (const [k, n] of counts) if (n > best) { best = n; bgKey = k; }
    // zeminin gerçek ortalaması
    let br = 0, bg = 0, bb = 0, bn = 0, ink = null, inkD = 0;
    for (let i = 0; i < data.length; i += 4) {
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      if (key === bgKey) { br += data[i]; bg += data[i + 1]; bb += data[i + 2]; bn++; }
    }
    br /= bn; bg /= bn; bb /= bn;
    for (let i = 0; i < data.length; i += 4) {
      const d = Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg) + Math.abs(data[i + 2] - bb);
      if (d > inkD) { inkD = d; ink = [data[i], data[i + 1], data[i + 2]]; }
    }
    return { bg: hex(br, bg, bb), ink: ink && inkD > 60 ? hex(...ink) : null };
  } catch {
    return null; // güvenlik kısıtı vb.
  }
}
