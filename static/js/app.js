import { $, $$, h, icon } from './util.js';
import { mountEditor } from './editor.js';
import { TOOLS, mountTool } from './tools.js';

export const GROUPS = [
  { title: 'Düzenle', items: ['editor', 'pages', 'watermark', 'page-numbers', 'crop', 'redact'] },
  { title: 'Birleştir & Ayır', items: ['merge', 'split', 'nup', 'remove-blank'] },
  { title: 'PDF’ten Dönüştür', items: ['to-docx', 'to-excel', 'to-pptx', 'to-images', 'to-text', 'extract-images'] },
  { title: 'PDF’e Dönüştür', items: ['images-to-pdf', 'office-to-pdf'] },
  { title: 'Optimize & Güvenlik', items: ['compress', 'ocr', 'encrypt', 'decrypt', 'flatten', 'repair', 'info'] },
];

const POPULAR = ['editor', 'merge', 'compress', 'to-docx', 'split', 'redact'];
const NEW = new Set(['crop', 'redact', 'nup', 'remove-blank', 'to-excel', 'to-text', 'extract-images', 'flatten', 'repair', 'info']);

export const ALL = {
  editor: { title: 'PDF Düzenle', icon: 'edit', desc: 'Yazıları değiştir/sil, metin ekle, beyaz silgi, fosforlu kalem, çizim, imza.' },
  ...TOOLS,
};

// Araçlar arası dosya aktarımı (ör. sonuç PDF'ini editörde açmak)
export const handoff = { file: null };

export function openInEditor(blob, name) {
  handoff.file = new File([blob], name, { type: 'application/pdf' });
  location.hash = '#editor';
}
window.openInEditor = openInEditor;

const trLower = (s) => String(s).toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');

// ------------------------------------------------------------------ menü
function buildNav() {
  const nav = $('#nav');
  nav.append(h('a', { href: '#home', 'data-view': 'home', class: 'nav-item', html: icon('home', 18) + '<span>Tüm Araçlar</span>' }));
  for (const g of GROUPS) {
    nav.append(h('div', { class: 'nav-group' }, g.title));
    for (const id of g.items) {
      const t = ALL[id];
      nav.append(h('a', { href: '#' + id, 'data-view': id, class: 'nav-item', html: icon(t.icon, 18) + `<span>${t.title}</span>` }));
    }
  }
}

function drawer(open) {
  document.body.classList.toggle('drawer-open', open);
  $('#backdrop').hidden = !open;
  $('#menu-open').setAttribute('aria-expanded', String(open));
  if (open) { const a = $('.nav-item.active') || $('.nav-item'); a && a.focus(); }
}

// ------------------------------------------------------------------ tema
function applyTheme(mode) {
  if (mode === 'light' || mode === 'dark') document.documentElement.setAttribute('data-theme', mode);
  else document.documentElement.removeAttribute('data-theme');
  try { mode === 'auto' ? localStorage.removeItem('pdfed.theme') : localStorage.setItem('pdfed.theme', mode); } catch {}
  $$('#theme-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
}

function buildThemeSwitch() {
  let cur = 'auto';
  try { cur = localStorage.getItem('pdfed.theme') || 'auto'; } catch {}
  const box = $('#theme-switch');
  for (const [mode, ic, label] of [['light', 'sun', 'Açık tema'], ['auto', 'auto', 'Sistem teması'], ['dark', 'moon', 'Koyu tema']]) {
    box.append(h('button', { type: 'button', 'data-mode': mode, title: label, 'aria-label': label, 'aria-pressed': String(mode === cur), onclick: () => applyTheme(mode), html: icon(ic, 16) }));
  }
}

// ------------------------------------------------------------------ ana sayfa
function card(id) {
  const t = ALL[id];
  return h('a', { class: 'card' + (id === 'editor' ? ' featured' : ''), href: '#' + id, 'data-id': id },
    h('div', { class: 'card-icon', html: icon(t.icon, 24) }),
    h('div', {},
      h('div', { class: 'card-title' }, t.title, NEW.has(id) ? h('span', { class: 'badge' }, 'Yeni') : ''),
      h('div', { class: 'card-desc' }, t.desc)));
}

function home(main) {
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Araç ara: birleştir, word, imza, sıkıştır…', 'aria-label': 'Araç ara', autocomplete: 'off', enterkeyhint: 'go' });
  const sections = GROUPS.map((g) => h('section', { class: 'tool-group' }, h('h2', {}, g.title), h('div', { class: 'cards' }, ...g.items.map(card))));
  const empty = h('p', { class: 'muted empty', hidden: true }, 'Aramanızla eşleşen bir araç bulunamadı.');

  search.addEventListener('input', () => {
    const q = trLower(search.value.trim());
    let any = false;
    for (const sec of sections) {
      let vis = 0;
      for (const c of $$('.card', sec)) {
        const t = ALL[c.dataset.id];
        const ok = !q || trLower(`${t.title} ${t.desc} ${c.dataset.id}`).includes(q);
        c.hidden = !ok;
        if (ok) vis++;
      }
      sec.hidden = !vis;
      any = any || vis > 0;
    }
    empty.hidden = any;
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = $$('.card', main).find((c) => !c.hidden && !c.closest('[hidden]')); if (first) location.hash = first.getAttribute('href'); }
  });

  const toolCount = Object.keys(ALL).length;
  main.append(h('div', { class: 'home' },
    h('section', { class: 'hero' },
      h('h1', {}, 'PDF dosyalarınız için ', h('span', { class: 'grad' }, 'ihtiyacınız olan her şey')),
      h('p', { class: 'lead' }, `Düzenleyin, birleştirin, dönüştürün, sansürleyin ve imzalayın. ${toolCount} araç, tamamen ücretsiz, kayıt gerekmez.`),
      h('div', { class: 'search-wrap' }, h('span', { class: 'search-ic', html: icon('search', 18) }), search),
      h('div', { class: 'chips' }, ...POPULAR.map((id) => h('a', { class: 'chip', href: '#' + id, html: icon(ALL[id].icon, 15) + ALL[id].title })))),
    ...sections,
    empty,
    h('section', { class: 'why' },
      ...[
        ['shield', 'Dosyalarınız cihazınızda kalır', 'Tüm işlemler tarayıcınızda yapılır. Dosyalar hiçbir sunucuya yüklenmez, kimse göremez.'],
        ['bolt', 'Kurulum ve hesap gerekmez', 'Hesap açmanız ya da program yüklemeniz gerekmez. Sayfa bir kez yüklendikten sonra internetsiz de çalışır.'],
        ['phone', 'Her cihazda çalışır', 'Bilgisayar, tablet ve telefonda kullanılabilir. İsterseniz ana ekrana uygulama olarak ekleyebilirsiniz.'],
      ].map(([ic, t, d]) => h('div', { class: 'why-item' }, h('div', { class: 'card-icon', html: icon(ic, 22) }), h('div', {}, h('b', {}, t), h('p', { class: 'muted' }, d))))),
    h('footer', { class: 'site-foot muted' }, `© ${new Date().getFullYear()} PDF Düzenleyici · Dosyalarınız cihazınızdan çıkmaz.`)));

  if (window.matchMedia && window.matchMedia('(hover: hover) and (min-width: 861px)').matches) search.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ yönlendirme
let cleanup = null;
function route() {
  const id = (location.hash || '#home').slice(1).split('?')[0];
  const main = $('#main');
  if (cleanup) { cleanup(); cleanup = null; }
  main.innerHTML = '';
  main.className = id === 'editor' ? 'is-editor' : '';
  for (const a of $$('.nav-item')) {
    const on = a.dataset.view === id || (a.dataset.view === 'home' && !ALL[id]);
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const t = ALL[id];
  document.title = t ? `${t.title} – PDF Düzenleyici` : 'PDF Düzenleyici – Ücretsiz Online PDF Araçları';
  $('#topbar-title').textContent = t ? t.title : 'PDF Düzenleyici';
  if (id === 'editor') cleanup = mountEditor(main, handoff);
  else if (TOOLS[id]) cleanup = mountTool(main, id);
  else home(main);
  main.scrollTop = 0;
  drawer(false);
}

// ------------------------------------------------------------------ başlangıç
buildNav();
buildThemeSwitch();
$('#menu-open').addEventListener('click', () => drawer(true));
$('#menu-close').addEventListener('click', () => drawer(false));
$('#backdrop').addEventListener('click', () => drawer(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('drawer-open')) drawer(false); });
// Dosya bırakma alanı dışına bırakılan dosyalar tarayıcıda açılıp sayfayı terk etmesin
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
window.addEventListener('hashchange', route);
route();
window.__appReady = true;

// PWA: ana ekrana eklenebilir, arayüz önbellekten hızlı açılır (yalnızca HTTPS veya localhost'ta)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// Dosya ile açma (PWA dosya ilişkilendirmesi, Chrome/Edge masaüstü)
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (params) => {
    if (!params.files || !params.files.length) return;
    const f = await params.files[0].getFile();
    openInEditor(f, f.name);
  });
}
