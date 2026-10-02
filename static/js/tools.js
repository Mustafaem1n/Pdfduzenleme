import { $, $$, h, icon, busy, download, toast, dropzone, loadPdf, renderThumb, formatSize, lib, readBytes } from './util.js';
import * as OPS from './ops.js';

const PDF = '.pdf,application/pdf';
const IMG = 'image/*,.jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif';
const OFFICE = '.docx,.xlsx,.xls,.xlsm,.ods,.csv,.txt,.md,.log,.json,.xml,.html,.htm';

export const TOOLS = {
  pages: {
    title: 'Sayfa Düzenle', icon: 'pages', custom: 'pages',
    desc: 'Sayfaları sürükleyerek sırala, döndür, sil, çoğalt, boş sayfa ekle.',
  },
  watermark: {
    title: 'Filigran Ekle', icon: 'watermark', op: 'watermark', busy: 'Filigran ekleniyor…',
    desc: 'Tüm sayfalara çapraz, yarı saydam yazı ekle.',
    fields: [
      { name: 'text', label: 'Filigran yazısı', type: 'text', value: 'GİZLİ', required: true },
      { name: 'size', label: 'Yazı boyutu', type: 'number', value: 60, min: 8, max: 300 },
      { name: 'color', label: 'Renk', type: 'color', value: '#e5484d' },
      { name: 'opacity', label: 'Saydamlık', type: 'range', value: 0.25, min: 0.05, max: 1, step: 0.05 },
      { name: 'angle', label: 'Açı (derece)', type: 'number', value: 45, min: -180, max: 180 },
      { name: 'pages', label: 'Sayfalar (boş = tümü)', type: 'text', value: '', placeholder: 'örn. 1-3, 5' },
    ],
  },
  'page-numbers': {
    title: 'Sayfa Numarası', icon: 'number', op: 'pageNumbers', busy: 'Numaralar ekleniyor…',
    desc: 'Sayfalara istediğin konum ve biçimde numara bas.',
    fields: [
      { name: 'position', label: 'Konum', type: 'select', value: 'bottom-center', options: [
        ['bottom-center', 'Alt orta'], ['bottom-right', 'Alt sağ'], ['bottom-left', 'Alt sol'],
        ['top-center', 'Üst orta'], ['top-right', 'Üst sağ'], ['top-left', 'Üst sol']] },
      { name: 'fmt', label: 'Biçim', type: 'select', value: '{n}', options: [
        ['{n}', '1'], ['Sayfa {n}', 'Sayfa 1'], ['{n} / {total}', '1 / 10'], ['Sayfa {n} / {total}', 'Sayfa 1 / 10'], ['- {n} -', '- 1 -']] },
      { name: 'start', label: 'Başlangıç numarası', type: 'number', value: 1, min: 0 },
      { name: 'size', label: 'Yazı boyutu', type: 'number', value: 11, min: 6, max: 48 },
      { name: 'color', label: 'Renk', type: 'color', value: '#000000' },
      { name: 'skip_first', label: 'İlk sayfayı (kapak) numaralandırma', type: 'checkbox', value: false },
    ],
  },
  merge: {
    title: 'PDF Birleştir', icon: 'merge', op: 'merge', multiple: true, accept: PDF + ',' + IMG,
    busy: 'Birleştiriliyor…', fileField: 'files', minFiles: 2, reorder: true,
    desc: 'Birden fazla PDF’i (ve görseli) istediğin sırayla tek dosyada birleştir.',
  },
  split: {
    title: 'PDF Ayır', icon: 'split', op: 'split', busy: 'Ayrılıyor…', thumbsSelect: true,
    desc: 'Sayfa aralıklarına göre böl, her sayfayı ayır veya seçtiğin sayfaları çıkar.',
    fields: [
      { name: 'mode', label: 'Ayırma şekli', type: 'select', value: 'ranges', options: [
        ['ranges', 'Aralıklara göre (her aralık ayrı PDF)'], ['extract', 'Seçilen sayfaları tek PDF olarak çıkar'],
        ['each', 'Her sayfayı ayrı PDF yap'], ['every', 'Her N sayfada bir böl']] },
      { name: 'ranges', label: 'Sayfa aralıkları', type: 'text', value: '', placeholder: 'örn. 1-3, 4-6, 9',
        help: 'Küçük resimlere tıklayarak da seçebilirsin.', showIf: (v) => v.mode === 'ranges' || v.mode === 'extract' },
      { name: 'ranges', key: 'every', label: 'Kaç sayfada bir?', type: 'number', value: 2, min: 1, showIf: (v) => v.mode === 'every' },
    ],
  },
  'to-docx': {
    title: 'PDF → Word', icon: 'word', op: 'toDocx', busy: 'Word’e dönüştürülüyor…',
    desc: 'PDF’i düzenlenebilir Word (.docx) belgesine çevir.',
    fields: [
      { name: 'mode', label: 'Dönüştürme türü', type: 'select', value: 'text', options: [
        ['text', 'Düzenlenebilir metin (paragraflar, yazı tipleri)'], ['image', 'Birebir görünüm (her sayfa bir görsel)']] },
    ],
    note: 'Metin tabanlı PDF’lerde en iyi sonucu verir. Taranmış PDF’ler için önce OCR uygulayın.',
  },
  'to-pptx': {
    title: 'PDF → PowerPoint', icon: 'ppt', op: 'toPptx', busy: 'PowerPoint’e dönüştürülüyor…',
    desc: 'PDF sayfalarını PowerPoint (.pptx) slaytlarına çevir.',
    fields: [
      { name: 'mode', label: 'Dönüştürme türü', type: 'select', value: 'editable', options: [
        ['editable', 'Düzenlenebilir (metin kutuları)'], ['image', 'Birebir görünüm (her sayfa bir görsel)']] },
    ],
  },
  'to-images': {
    title: 'PDF → Görsel', icon: 'image', op: 'toImages', busy: 'Görsellere dönüştürülüyor…',
    desc: 'Her sayfayı JPG veya PNG görseline çevir (ZIP olarak).',
    fields: [
      { name: 'fmt', label: 'Biçim', type: 'select', value: 'png', options: [['png', 'PNG'], ['jpg', 'JPG']] },
      { name: 'dpi', label: 'Çözünürlük', type: 'select', value: '150', options: [['72', '72 DPI (ekran)'], ['150', '150 DPI (standart)'], ['300', '300 DPI (baskı)']] },
    ],
  },
  'images-to-pdf': {
    title: 'Görsel → PDF', icon: 'toPdf', op: 'imagesToPdf', multiple: true, accept: IMG,
    busy: 'PDF oluşturuluyor…', fileField: 'files', reorder: true,
    desc: 'JPG, PNG ve diğer görselleri tek bir PDF’te topla.',
    fields: [
      { name: 'page_size', label: 'Sayfa boyutu', type: 'select', value: 'a4', options: [['a4', 'A4'], ['auto', 'Görsel boyutunda']] },
      { name: 'margin', label: 'Kenar boşluğu (pt)', type: 'number', value: 20, min: 0, max: 100 },
    ],
  },
  'office-to-pdf': {
    title: 'Office → PDF', icon: 'toPdf', custom: 'office', accept: OFFICE,
    desc: 'Word (.docx), Excel (.xlsx, .xls, .csv), metin ve HTML dosyalarını PDF’e çevir.',
    dzTitle: 'Word / Excel / metin dosyasını bırakın',
  },
  compress: {
    title: 'PDF Sıkıştır', icon: 'compress', op: 'compress', busy: 'Sıkıştırılıyor…', showSaving: true,
    desc: 'Görselleri optimize ederek dosya boyutunu küçült.',
    fields: [
      { name: 'level', label: 'Sıkıştırma seviyesi', type: 'select', value: 'medium', options: [
        ['low', 'Düşük (en iyi kalite)'], ['medium', 'Orta (önerilen)'], ['high', 'Yüksek (küçük dosya)'],
        ['extreme', 'En yüksek: sayfaları görüntüye çevir (taranmış belgeler için)']] },
    ],
    note: 'Belgedeki fotoğraflar yeniden boyutlandırılıp sıkıştırılır; yazılar ve çizimler aynen korunur. “En yüksek” seçeneğinde metin seçilemez hale gelir.',
  },
  ocr: {
    title: 'OCR (Metin Tanıma)', icon: 'ocr', op: 'ocr', busy: 'Metin tanınıyor… (sayfa sayısına göre sürebilir)',
    desc: 'Taranmış PDF’teki yazıları seçilebilir ve aranabilir hale getir.',
    fields: [
      { name: 'lang', label: 'Belge dili', type: 'select', value: 'tur+eng', options: [['tur+eng', 'Türkçe + İngilizce'], ['tur', 'Türkçe'], ['eng', 'İngilizce']] },
      { name: 'skip_text', label: 'Zaten seçilebilir metni olan sayfaları atla', type: 'checkbox', value: true },
    ],
    note: 'Metin tanıma tamamen cihazınızda çalışır. İlk kullanımda tanıma motoru (~10 MB) bir kez indirilir; sayfa başına birkaç saniye sürebilir.',
  },
  encrypt: {
    title: 'Şifrele', icon: 'lock', op: 'encrypt', busy: 'Şifreleniyor…',
    desc: 'PDF’e açılış şifresi koy (AES-256).',
    fields: [
      { name: 'password', label: 'Şifre', type: 'password', required: true },
      { name: 'password2', label: 'Şifre (tekrar)', type: 'password', required: true, local: true },
    ],
    validate: (v) => (v.password !== v.password2 ? 'Şifreler eşleşmiyor.' : null),
  },
  decrypt: {
    title: 'Şifre Kaldır', icon: 'unlock', op: 'decrypt', busy: 'Şifre kaldırılıyor…',
    desc: 'Şifreli PDF’in şifresini kaldır (şifreyi bilmen gerekir).',
    fields: [{ name: 'password', label: 'Mevcut şifre', type: 'password' }],
  },
  // ---------------------------------------------------------------- ek araçlar
  redact: {
    title: 'Sansürle (Karart)', button: 'Sansürle', icon: 'redact', op: 'redact', busy: 'Hassas bilgiler aranıyor ve siliniyor…',
    desc: 'Kelimeleri, e-posta, telefon, TC kimlik no, IBAN ve kart numaralarını kalıcı olarak kaldır.',
    note: 'Bulunan metinler yalnızca örtülmez, PDF’ten gerçekten silinir ve geri getirilemez. Belgenin meta verileri de temizlenir. Taranmış belgelerde önce OCR uygulayın.',
    fields: [
      { name: 'terms', label: 'Sansürlenecek kelimeler (her satıra bir tane)', type: 'textarea', value: '', placeholder: 'örn.\nAhmet Yılmaz\nGizli Proje', wide: true },
      { name: 'email', label: 'E-posta adresleri', type: 'checkbox', value: false, inline: true },
      { name: 'phone', label: 'Telefon numaraları', type: 'checkbox', value: false, inline: true },
      { name: 'tckn', label: 'TC kimlik numaraları', type: 'checkbox', value: false, inline: true },
      { name: 'iban', label: 'IBAN numaraları', type: 'checkbox', value: false, inline: true },
      { name: 'card', label: 'Kredi kartı numaraları', type: 'checkbox', value: false, inline: true },
      { name: 'fill', label: 'Kapatma rengi', type: 'select', value: '#000000', options: [['#000000', 'Siyah'], ['#ffffff', 'Beyaz']] },
    ],
    validate: (v) => (!String(v.terms).trim() && !['email', 'phone', 'tckn', 'iban', 'card'].some((k) => v[k]) ? 'Bir kelime yazın ya da en az bir seçenek işaretleyin.' : null),
  },
  crop: {
    title: 'PDF Kırp', icon: 'crop', op: 'crop', busy: 'Kırpılıyor…',
    desc: 'Boş kenarları otomatik kırp ya da milimetre cinsinden kenar boşluğu belirle.',
    fields: [
      { name: 'mode', label: 'Kırpma şekli', type: 'select', value: 'auto', options: [['auto', 'Otomatik (boş kenarları kaldır)'], ['margins', 'Elle (kenarlardan kesilecek mm)']] },
      { name: 'padding', label: 'Bırakılacak pay (mm)', type: 'number', value: 5, min: 0, max: 50, showIf: (v) => v.mode === 'auto' },
      { name: 'top', label: 'Üst (mm)', type: 'number', value: 10, min: 0, max: 500, showIf: (v) => v.mode === 'margins' },
      { name: 'bottom', label: 'Alt (mm)', type: 'number', value: 10, min: 0, max: 500, showIf: (v) => v.mode === 'margins' },
      { name: 'left', label: 'Sol (mm)', type: 'number', value: 10, min: 0, max: 500, showIf: (v) => v.mode === 'margins' },
      { name: 'right', label: 'Sağ (mm)', type: 'number', value: 10, min: 0, max: 500, showIf: (v) => v.mode === 'margins' },
      { name: 'pages', label: 'Sayfalar (boş = tümü)', type: 'text', value: '', placeholder: 'örn. 1-3, 5' },
    ],
  },
  nup: {
    title: 'Sayfaları Birleştir (N-up)', button: 'Oluştur', icon: 'nup', op: 'nup', busy: 'Sayfalar yerleştiriliyor…',
    desc: 'Bir kağıda 2, 4, 6, 9 veya 16 sayfa sığdır ya da tüm sayfaları A4’e uyarla. Baskıda kağıt tasarrufu.',
    fields: [
      { name: 'per_sheet', label: 'Bir kağıttaki sayfa', type: 'select', value: '2', options: [
        ['1', '1 (sadece kağıt boyutuna uyarla)'], ['2', '2 sayfa'], ['4', '4 sayfa'], ['6', '6 sayfa'], ['8', '8 sayfa'], ['9', '9 sayfa'], ['16', '16 sayfa']] },
      { name: 'paper', label: 'Kağıt boyutu', type: 'select', value: 'a4', options: [['a4', 'A4'], ['a3', 'A3'], ['a5', 'A5'], ['letter', 'Letter'], ['legal', 'Legal']] },
      { name: 'margin', label: 'Kenar boşluğu (mm)', type: 'number', value: 8, min: 0, max: 40 },
      { name: 'order', label: 'Sıralama', type: 'select', value: 'row', options: [['row', 'Soldan sağa, sonra aşağı'], ['col', 'Yukarıdan aşağı, sonra sağa']] },
      { name: 'border', label: 'Sayfaların etrafına ince çerçeve çiz', type: 'checkbox', value: false },
    ],
  },
  'remove-blank': {
    title: 'Boş Sayfaları Sil', icon: 'blank', op: 'removeBlank', busy: 'Boş sayfalar aranıyor…',
    desc: 'Taramalardaki ve belgelerdeki boş sayfaları otomatik bul ve kaldır.',
    fields: [
      { name: 'sensitivity', label: 'Hassasiyet', type: 'select', value: 'normal', options: [
        ['strict', 'Sadece tamamen boş sayfalar'], ['normal', 'Normal (önerilen)'], ['loose', 'Leke/gölge olan taramalar dahil']] },
    ],
  },
  'to-excel': {
    title: 'PDF → Excel', icon: 'excel', op: 'toExcel', busy: 'Tablolar Excel’e aktarılıyor…',
    desc: 'PDF’teki tabloları Excel (.xlsx) çalışma sayfalarına aktar.',
    note: 'Her tablo ayrı bir sayfaya yazılır, sayılar sayı olarak aktarılır. Tablo bulunamazsa metin satırları sütunlara bölünerek aktarılır.',
  },
  'to-text': {
    title: 'PDF → Metin', icon: 'text', op: 'toText', busy: 'Metin çıkarılıyor…',
    desc: 'PDF’teki tüm yazıları düz metin (.txt) dosyası olarak al.',
    fields: [{ name: 'page_marks', label: 'Sayfa başlıklarını ekle (===== Sayfa 1 =====)', type: 'checkbox', value: true }],
  },
  'extract-images': {
    title: 'Görselleri Çıkar', icon: 'images', op: 'extractImages', busy: 'Görseller çıkarılıyor…',
    desc: 'PDF’in içindeki fotoğraf ve görselleri orijinal kalitesinde ZIP olarak indir.',
    fields: [
      { name: 'min_px', label: 'En küçük görsel boyutu', type: 'select', value: '50', options: [
        ['0', 'Hepsi (simgeler dahil)'], ['50', '50 pikselden büyük'], ['150', '150 pikselden büyük'], ['400', '400 pikselden büyük']] },
    ],
  },
  flatten: {
    title: 'PDF Düzleştir', icon: 'flatten', op: 'flatten', busy: 'Düzleştiriliyor…',
    desc: 'Doldurulmuş form alanlarını ve notları sayfaya kalıcı olarak göm; artık değiştirilemesin.',
  },
  repair: {
    title: 'PDF Onar', icon: 'repair', op: 'repair', busy: 'Onarılıyor…',
    desc: 'Açılmayan ya da hata veren bozuk PDF dosyalarını kurtarmayı dene.',
  },
  info: {
    title: 'Bilgi & Meta Veri', icon: 'info', custom: 'info',
    desc: 'Sayfa sayısı, boyut, fontlar gibi bilgileri gör; başlık ve yazar bilgisini düzenle ya da tamamen temizle.',
  },
};

// ------------------------------------------------------------------ ortak iskelet
/** İşlemi bekleme ekranıyla çalıştırır; beklenmedik hataları anlaşılır mesaja çevirir */
export async function perform(fn, text = 'İşleniyor…') {
  busy(true, text);
  await new Promise((r) => setTimeout(r, 30)); // bekleme ekranı çizilsin
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    const msg = (e && e.message) || String(e);
    if (/memory|allocation|Array buffer/i.test(msg)) throw new Error('Cihazın belleği bu dosya için yetersiz kaldı. Daha küçük parçalarla deneyin.');
    throw new Error(msg);
  } finally {
    busy(false);
  }
}

function header(t) {
  return h('header', { class: 'tool-head' },
    h('div', { class: 'tool-icon', html: icon(t.icon, 26) }),
    h('div', {}, h('h1', {}, t.title), h('p', {}, t.desc)));
}

function resultCard(res, extra) {
  const isPdf = res.filename.toLowerCase().endsWith('.pdf');
  return h('div', { class: 'result' },
    h('div', { class: 'result-icon', html: icon('file', 22) }),
    h('div', { class: 'result-info' },
      h('div', { class: 'result-name' }, res.filename),
      h('div', { class: 'muted' }, formatSize(res.blob.size), extra ? ' · ' + extra : '', res.info ? ' · ' + res.info : '', ' · indirildi')),
    h('div', { class: 'result-actions' },
      h('button', { class: 'btn', onclick: () => download(res.blob, res.filename), html: icon('save', 16) + 'Tekrar indir' }),
      isPdf && h('button', { class: 'btn', onclick: () => window.openInEditor(res.blob, res.filename), html: icon('edit', 16) + 'Editörde aç' })));
}

function fieldEl(f, vals, onChange) {
  const id = 'f_' + (f.key || f.name);
  let input;
  if (f.type === 'select') {
    input = h('select', { id }, ...f.options.map(([v, l]) => h('option', { value: v, selected: String(vals[f.key || f.name]) === v }, l)));
  } else if (f.type === 'checkbox') {
    input = h('input', { id, type: 'checkbox', checked: !!vals[f.key || f.name] });
  } else if (f.type === 'textarea') {
    input = h('textarea', { id, rows: 4, placeholder: f.placeholder });
    input.value = vals[f.key || f.name] ?? '';
  } else {
    input = h('input', { id, type: f.type, value: vals[f.key || f.name] ?? '', min: f.min, max: f.max, step: f.step, placeholder: f.placeholder });
  }
  const out = f.type === 'range' ? h('span', { class: 'range-val' }, Math.round(vals[f.name] * 100) + '%') : null;
  // Seçim kutuları ve açılır listeler eski tarayıcılarda yalnızca 'change' olayı üretir
  const evt = f.type === 'checkbox' || f.type === 'select' ? 'change' : 'input';
  input.addEventListener(evt, () => {
    const v = f.type === 'checkbox' ? input.checked : input.value;
    vals[f.key || f.name] = v;
    if (out) out.textContent = Math.round(v * 100) + '%';
    onChange();
  });
  if (f.type === 'checkbox') {
    return h('label', { class: 'field check' + (f.inline ? ' inline' : '') }, input, h('span', {}, f.label));
  }
  return h('label', { class: 'field' + (f.wide ? ' wide' : ''), for: id },
    h('span', { class: 'field-label' }, f.label),
    h('div', { class: 'field-row' }, input, out),
    f.help && h('span', { class: 'field-help' }, f.help));
}

// ------------------------------------------------------------------ genel araç
export function mountTool(main, id) {
  const t = TOOLS[id];
  if (t.custom === 'pages') return mountPages(main, t);
  if (t.custom === 'info') return mountInfo(main, t);
  if (t.custom === 'office') return mountOffice(main, t);

  let files = [];
  const vals = {};
  for (const f of t.fields || []) vals[f.key || f.name] = f.value ?? '';
  let pdfDoc = null;
  let selected = new Set();

  const wrap = h('div', { class: 'tool' }, header(t));
  const dz = dropzone({ accept: t.accept || PDF, multiple: !!t.multiple, title: t.dzTitle, onFiles: addFiles });
  const fileList = h('div', { class: 'file-list' });
  const thumbs = h('div', { class: 'thumb-grid small' });
  const form = h('div', { class: 'form' });
  const resultBox = h('div');
  const runBtn = h('button', { class: 'btn primary lg', onclick: run }, t.button || (t.title.includes('→') ? 'Dönüştür' : t.title.replace(/^PDF /, '')));
  const addMore = h('button', { class: 'btn ghost', onclick: () => dz.pick(), html: icon('plus', 16) + 'Dosya ekle' });

  wrap.append(dz, fileList, thumbs, form, t.note ? h('p', { class: 'note' }, t.note) : '', h('div', { class: 'actions' }, runBtn), resultBox);
  main.append(wrap);

  function buildForm() {
    form.innerHTML = '';
    for (const f of t.fields || []) {
      if (f.showIf && !f.showIf(vals)) continue;
      form.append(fieldEl(f, vals, () => { if (f.type === 'select') buildForm(); if (f.name === 'ranges') syncSelFromText(); }));
    }
  }

  async function addFiles(newFiles) {
    files = t.multiple ? files.concat(newFiles) : newFiles.slice(0, 1);
    resultBox.innerHTML = '';
    renderFiles();
    if (t.thumbsSelect && files[0]) {
      try {
        pdfDoc = await loadPdf(new Uint8Array(await files[0].arrayBuffer()));
        selected = new Set();
        renderThumbs();
      } catch (e) {
        toast('PDF açılamadı: ' + e.message, 'error');
      }
    }
  }

  function renderFiles() {
    fileList.innerHTML = '';
    dz.classList.toggle('compact', files.length > 0);
    files.forEach((f, i) => {
      const row = h('div', { class: 'file-row', draggable: !!t.reorder },
        t.reorder && h('span', { class: 'grip', html: icon('grip', 16) }),
        h('span', { class: 'file-thumb' }),
        h('div', { class: 'file-meta' }, h('div', { class: 'file-name' }, f.name), h('div', { class: 'muted' }, formatSize(f.size))),
        t.reorder && h('button', { class: 'icon-btn', title: 'Yukarı', disabled: i === 0, onclick: () => move(i, i - 1), html: icon('up', 16) }),
        t.reorder && h('button', { class: 'icon-btn', title: 'Aşağı', disabled: i === files.length - 1, onclick: () => move(i, i + 1), html: icon('down', 16) }),
        h('button', { class: 'icon-btn danger', title: 'Kaldır', onclick: () => { files.splice(i, 1); renderFiles(); if (!files.length) thumbs.innerHTML = ''; }, html: icon('x', 16) }));
      if (t.reorder) {
        row.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/idx', i); row.classList.add('dragging'); });
        row.addEventListener('dragend', () => row.classList.remove('dragging'));
        row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop-target'); });
        row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
        row.addEventListener('drop', (e) => {
          e.preventDefault(); e.stopPropagation();
          const from = +e.dataTransfer.getData('text/idx');
          if (!Number.isNaN(from)) move(from, i);
        });
      }
      fillThumb(f, row.querySelector('.file-thumb'));
      fileList.append(row);
    });
    if (t.multiple && files.length) fileList.append(addMore);
    runBtn.disabled = files.length < (t.minFiles || 1);
  }

  async function fillThumb(f, el) {
    try {
      if (f.type.startsWith('image/')) {
        el.append(h('img', { src: URL.createObjectURL(f) }));
      } else if (f.name.toLowerCase().endsWith('.pdf')) {
        const pdf = await loadPdf(new Uint8Array(await f.arrayBuffer()));
        el.append(await renderThumb(pdf, 1, 40));
        el.parentElement.querySelector('.file-meta .muted').textContent = `${pdf.numPages} sayfa · ${formatSize(f.size)}`;
      } else {
        el.innerHTML = icon('file', 22);
      }
    } catch { el.innerHTML = icon('file', 22); }
  }

  function move(from, to) {
    if (to < 0 || to >= files.length) return;
    const [f] = files.splice(from, 1);
    files.splice(to, 0, f);
    renderFiles();
  }

  async function renderThumbs() {
    thumbs.innerHTML = '';
    if (!pdfDoc) return;
    thumbs.append(h('div', { class: 'thumb-hint muted' }, `${pdfDoc.numPages} sayfa — seçmek için tıklayın`));
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const card = h('div', { class: 'thumb', 'data-p': i, onclick: () => toggleSel(i) }, h('div', { class: 'thumb-img' }), h('div', { class: 'thumb-no' }, i));
      thumbs.append(card);
    }
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const c = await renderThumb(pdfDoc, i, 110);
      const el = thumbs.querySelector(`.thumb[data-p="${i}"] .thumb-img`);
      if (!el) return;
      el.append(c);
    }
  }

  function toggleSel(i) {
    if (vals.mode !== 'extract') { vals.mode = 'extract'; buildForm(); }
    selected.has(i) ? selected.delete(i) : selected.add(i);
    vals.ranges = compress([...selected].sort((a, b) => a - b));
    const inp = $('#f_ranges'); if (inp) inp.value = vals.ranges;
    paintSel();
  }
  function syncSelFromText() {
    selected = new Set();
    for (const part of String(vals.ranges).split(/[,;]/)) {
      const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (m) for (let k = +m[1]; k <= +(m[2] || m[1]); k++) selected.add(k);
    }
    paintSel();
  }
  function paintSel() { $$('.thumb', thumbs).forEach((el) => el.classList.toggle('sel', selected.has(+el.dataset.p))); }

  async function run() {
    const err = t.validate && t.validate(vals);
    if (err) return toast(err, 'error');
    for (const f of t.fields || []) if (f.required && !String(vals[f.key || f.name]).trim()) return toast(f.label + ' gerekli.', 'error');
    const fields = {};
    for (const f of t.fields || []) {
      if (f.local || (f.showIf && !f.showIf(vals))) continue;
      fields[f.name] = vals[f.key || f.name];
    }
    try {
      const res = await perform(() => OPS[t.op](t.multiple ? files : files[0], fields), t.busy);
      download(res.blob, res.filename);
      let extra = '';
      if (t.showSaving) {
        const before = files[0].size, after = res.blob.size;
        extra = after < before ? `%${Math.round((1 - after / before) * 100)} küçüldü (${formatSize(before)} → ${formatSize(after)})` : 'dosya zaten optimize';
      }
      resultBox.innerHTML = '';
      resultBox.append(resultCard(res, extra));
      toast('Tamamlandı', 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  buildForm();
  renderFiles();
}

function compress(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(i === j ? String(nums[i]) : `${nums[i]}-${nums[j]}`);
    i = j;
  }
  return out.join(', ');
}

// ------------------------------------------------------------------ sayfa düzenleyici
function mountPages(main, t) {
  let file = null, pdf = null, items = [], nextKey = 1, selectedKeys = new Set();
  const cache = new Map(); // src -> canvas
  const wrap = h('div', { class: 'tool wide' }, header(t));
  const dz = dropzone({ accept: PDF, onFiles: load });
  const bar = h('div', { class: 'pages-bar', hidden: true });
  const grid = h('div', { class: 'thumb-grid pages' });
  const resultBox = h('div');
  wrap.append(dz, bar, grid, resultBox);
  main.append(wrap);

  async function load([f]) {
    try {
      file = f;
      pdf = await loadPdf(new Uint8Array(await f.arrayBuffer()));
      cache.clear();
      items = Array.from({ length: pdf.numPages }, (_, i) => ({ key: nextKey++, src: i, rotate: 0 }));
      selectedKeys.clear();
      dz.classList.add('compact');
      bar.hidden = false;
      resultBox.innerHTML = '';
      renderBar();
      render();
    } catch (e) { toast('PDF açılamadı: ' + e.message, 'error'); }
  }

  function renderBar() {
    bar.innerHTML = '';
    const sel = () => (selectedKeys.size ? items.filter((it) => selectedKeys.has(it.key)) : items);
    bar.append(
      h('div', { class: 'muted' }, h('b', {}, file.name), ` · ${items.length} sayfa`, selectedKeys.size ? ` · ${selectedKeys.size} seçili` : ''),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn ghost', onclick: () => { sel().forEach((it) => (it.rotate = (it.rotate + 270) % 360)); render(); }, html: icon('rotL', 16) + 'Sola döndür' }),
      h('button', { class: 'btn ghost', onclick: () => { sel().forEach((it) => (it.rotate = (it.rotate + 90) % 360)); render(); }, html: icon('rotR', 16) + 'Sağa döndür' }),
      selectedKeys.size ? h('button', { class: 'btn ghost danger', onclick: () => { items = items.filter((it) => !selectedKeys.has(it.key)); selectedKeys.clear(); render(); }, html: icon('trash', 16) + 'Seçilenleri sil' }) : '',
      h('button', { class: 'btn ghost', onclick: () => { items.push({ key: nextKey++, blank: true, rotate: 0 }); render(); }, html: icon('plus', 16) + 'Boş sayfa' }),
      h('button', { class: 'btn primary', onclick: save, html: icon('save', 16) + 'Kaydet' }));
  }

  function moveItem(from, to) {
    if (to < 0 || to >= items.length) return;
    const [m] = items.splice(from, 1);
    items.splice(to, 0, m);
    render();
  }

  function render() {
    renderBar();
    grid.innerHTML = '';
    items.forEach((it, idx) => {
      const img = h('div', { class: 'thumb-img' });
      const card = h('div', { class: 'thumb page-card' + (selectedKeys.has(it.key) ? ' sel' : ''), draggable: true },
        img,
        h('div', { class: 'thumb-no' }, idx + 1, it.blank ? ' (boş)' : ''),
        h('div', { class: 'thumb-tools' },
          h('button', { class: 'icon-btn', title: 'Öne taşı', 'aria-label': 'Öne taşı', disabled: idx === 0, onclick: (e) => { e.stopPropagation(); moveItem(idx, idx - 1); }, html: icon('left', 15) }),
          h('button', { class: 'icon-btn', title: 'Sola döndür', onclick: (e) => { e.stopPropagation(); it.rotate = (it.rotate + 270) % 360; render(); }, html: icon('rotL', 15) }),
          h('button', { class: 'icon-btn', title: 'Sağa döndür', onclick: (e) => { e.stopPropagation(); it.rotate = (it.rotate + 90) % 360; render(); }, html: icon('rotR', 15) }),
          h('button', { class: 'icon-btn', title: 'Çoğalt', onclick: (e) => { e.stopPropagation(); items.splice(idx + 1, 0, { ...it, key: nextKey++ }); render(); }, html: icon('copy', 15) }),
          h('button', { class: 'icon-btn danger', title: 'Sil', onclick: (e) => { e.stopPropagation(); items.splice(idx, 1); selectedKeys.delete(it.key); render(); }, html: icon('trash', 15) }),
          h('button', { class: 'icon-btn', title: 'Arkaya taşı', 'aria-label': 'Arkaya taşı', disabled: idx === items.length - 1, onclick: (e) => { e.stopPropagation(); moveItem(idx, idx + 1); }, html: icon('right', 15) })));
      card.addEventListener('click', () => { selectedKeys.has(it.key) ? selectedKeys.delete(it.key) : selectedKeys.add(it.key); render(); });
      card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/idx', idx); card.classList.add('dragging'); });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
      card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('drop-target'); });
      card.addEventListener('dragleave', () => card.classList.remove('drop-target'));
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = +e.dataTransfer.getData('text/idx');
        if (Number.isNaN(from) || from === idx) return;
        const [m] = items.splice(from, 1);
        items.splice(idx, 0, m);
        render();
      });
      grid.append(card);
      paintThumb(it, img);
    });
  }

  async function paintThumb(it, el) {
    const inner = h('div', { class: 'rot', style: { transform: `rotate(${it.rotate}deg)` } });
    el.append(inner);
    if (it.blank) { inner.append(h('div', { class: 'blank-page' })); return; }
    if (!cache.has(it.src)) cache.set(it.src, renderThumb(pdf, it.src + 1, 130));
    const c = await cache.get(it.src);
    const img = h('img', { src: c.toDataURL() });
    inner.append(img);
  }

  async function save() {
    if (!items.length) return toast('En az bir sayfa kalmalı.', 'error');
    try {
      const res = await perform(() => OPS.rearrange(file, items.map((it) => (it.blank ? { blank: true } : { src: it.src, rotate: it.rotate }))), 'Kaydediliyor…');
      download(res.blob, res.filename);
      resultBox.innerHTML = '';
      resultBox.append(resultCard(res));
    } catch (e) { toast(e.message, 'error'); }
  }
}

// ------------------------------------------------------------------ bilgi & meta veri
const META_LABELS = [['title', 'Başlık'], ['author', 'Yazar'], ['subject', 'Konu'], ['keywords', 'Anahtar kelimeler'], ['creator', 'Oluşturan uygulama'], ['producer', 'PDF üreticisi']];

function pdfDate(s) {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s || '');
  if (!m) return s || '—';
  return `${m[3] || '01'}.${m[2] || '01'}.${m[1]}${m[4] ? ` ${m[4]}:${m[5] || '00'}` : ''}`;
}

function mountInfo(main, t) {
  let file = null;
  const wrap = h('div', { class: 'tool' }, header(t));
  const dz = dropzone({ accept: PDF, onFiles: load });
  const body = h('div');
  wrap.append(dz, body);
  main.append(wrap);

  async function load([f]) {
    file = f;
    body.innerHTML = '';
    try {
      const d = await perform(() => OPS.info(file), 'PDF inceleniyor…');
      dz.classList.add('compact');
      render(d);
    } catch (e) { toast(e.message, 'error'); }
  }

  function render(d) {
    const sizes = Object.entries(d.page_sizes).map(([k, n]) => (Object.keys(d.page_sizes).length > 1 ? `${k} (${n} sayfa)` : k)).join(', ');
    const rows = [
      ['Dosya', file.name], ['Dosya boyutu', formatSize(d.size)], ['Sayfa sayısı', d.pages], ['Sayfa boyutu', sizes],
      ['PDF sürümü', d.version || '—'], ['Oluşturulma', pdfDate(d.created)], ['Değiştirilme', pdfDate(d.modified)],
      ['Seçilebilir metin', d.has_text ? 'Var' : 'Yok (taranmış olabilir, OCR önerilir)'], ['Görsel sayısı', d.images],
      ['Form alanı', d.form_fields], ['Not / işaretleme', d.annotations], ['Fontlar', d.fonts.length ? d.fonts.join(', ') : '—'],
    ];
    const vals = { ...d.meta };
    const form = h('div', { class: 'form' }, ...META_LABELS.map(([k, label]) => {
      const inp = h('input', { type: 'text', value: vals[k] || '' });
      inp.addEventListener('input', () => (vals[k] = inp.value));
      return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), inp);
    }));
    const save = async (clear) => {
      try {
        const res = await perform(() => OPS.setMetadata(file, { meta: vals, clear }), 'Kaydediliyor…');
        download(res.blob, res.filename);
        resBox.innerHTML = '';
        resBox.append(resultCard(res, clear ? 'tüm meta veriler silindi' : 'meta veriler güncellendi'));
      } catch (e) { toast(e.message, 'error'); }
    };
    const resBox = h('div');
    body.append(
      h('div', { class: 'info-table' }, ...rows.map(([k, v]) => h('div', { class: 'info-row' }, h('div', { class: 'muted' }, k), h('div', {}, String(v))))),
      h('h2', { class: 'section-title' }, 'Belge özellikleri'),
      form,
      h('div', { class: 'actions row' },
        h('button', { class: 'btn primary lg', onclick: () => save(false) }, 'Kaydet ve indir'),
        h('button', { class: 'btn lg', onclick: () => save(true), title: 'Yazar, uygulama, tarih vb. tüm gizli bilgileri siler' }, 'Tüm meta verileri temizle')),
      resBox);
  }
}

// ------------------------------------------------------------------ Office → PDF
const PRINT_CSS = {
  base: '@page{margin:12mm}html,body{background:#fff;color:#111}body{font:11pt/1.4 Arial,Helvetica,sans-serif;margin:16px}'
    + '@media print{body{margin:0}}',
  sheet: 'table{border-collapse:collapse;font-size:9.5pt;margin-bottom:18px}td,th{border:1px solid #c8c8d0;padding:3px 6px;vertical-align:top}'
    + 'h2{font-size:13pt;margin:0 0 8px}h2:not(:first-child){page-break-before:always;break-before:page}',
  docx: '@page{margin:0}body{margin:0}.docx-wrapper{background:#e8e8ec!important;padding:16px!important}'
    + '@media print{.docx-wrapper{background:none!important;padding:0!important}.docx-wrapper>section.docx{box-shadow:none!important;margin:0!important;page-break-after:always;break-after:page}}',
};

function mountOffice(main, t) {
  const wrap = h('div', { class: 'tool wide-ish' }, header(t));
  const dz = dropzone({ accept: t.accept, title: t.dzTitle, onFiles: load });
  const body = h('div');
  wrap.append(dz,
    h('p', { class: 'note' }, 'Metin dosyaları doğrudan PDF olarak indirilir. Word, Excel ve HTML dosyaları önce burada görüntülenir; ardından “PDF olarak kaydet” düğmesine basıp açılan pencerede hedef olarak “PDF olarak kaydet”i seçin. Eski .doc / .ppt / .pptx biçimlerini önce Office’te .docx veya PDF olarak kaydedin.'),
    body);
  main.append(wrap);

  async function load([f]) {
    body.innerHTML = '';
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    try {
      if (['doc', 'ppt', 'pptx', 'pps', 'ppsx', 'odp', 'odt', 'rtf', 'pages', 'key'].includes(ext)) {
        throw new Error(`.${ext} biçimi tarayıcıda dönüştürülemiyor. Dosyayı Word/PowerPoint’te açıp “Farklı Kaydet → PDF” seçin ya da .docx olarak kaydedip tekrar deneyin.`);
      }
      if (['txt', 'md', 'log', 'json', 'xml'].includes(ext)) {
        const res = await perform(() => OPS.textToPdf(f), 'PDF oluşturuluyor…');
        download(res.blob, res.filename);
        body.append(resultCard(res));
        return;
      }
      const frame = h('iframe', { class: 'print-frame', title: 'Belge önizlemesi', sandbox: 'allow-same-origin allow-modals' });
      const kind = ext === 'docx' ? 'docx' : ext === 'html' || ext === 'htm' ? 'html' : 'sheet';
      const css = PRINT_CSS.base + (PRINT_CSS[kind] || '');
      const ready = new Promise((r) => { frame.onload = r; });
      let html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${css}</style></head><body></body></html>`;
      if (kind === 'html') {
        const src = await f.text();
        html = src.replace(/<head[^>]*>/i, (m) => `${m}<meta charset="utf-8"><style>${PRINT_CSS.base}</style>`);
        if (html === src) html = `<meta charset="utf-8"><style>${PRINT_CSS.base}</style>` + src;
      }
      frame.srcdoc = html;
      const printBtn = h('button', { class: 'btn primary lg', html: icon('save', 18) + 'PDF olarak kaydet', onclick: () => {
        try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { toast('Yazdırma penceresi açılamadı. Tarayıcınızın menüsünden “Yazdır”ı kullanın.', 'error'); }
      } });
      body.append(h('div', { class: 'actions row' }, printBtn, h('span', { class: 'muted print-hint' }, 'Yazdırma penceresinde hedef olarak “PDF olarak kaydet”i seçin.')), frame);
      await ready;
      const doc = frame.contentDocument;
      if (kind === 'docx') {
        await perform(async () => {
          const docx = await lib('docx');
          await docx.renderAsync(await f.arrayBuffer(), doc.body, doc.head, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true, experimental: true, useBase64URL: true });
        }, 'Word belgesi hazırlanıyor…');
      } else if (kind === 'sheet') {
        await perform(async () => {
          const XLSX = await lib('XLSX');
          const wb = ext === 'csv' ? XLSX.read(await f.text(), { type: 'string' }) : XLSX.read(await readBytes(f), { type: 'array' });
          let out = '';
          for (const name of wb.SheetNames) {
            const ws = wb.Sheets[name];
            if (!ws['!ref']) continue;
            out += `<h2>${name.replace(/[<>&]/g, '')}</h2>` + XLSX.utils.sheet_to_html(ws, { header: '', footer: '' });
          }
          doc.body.innerHTML = out || '<p>Tablo boş.</p>';
        }, 'Tablo hazırlanıyor…');
      }
      dz.classList.add('compact');
    } catch (e) {
      body.innerHTML = '';
      toast(e.message, 'error');
    }
  }
}
