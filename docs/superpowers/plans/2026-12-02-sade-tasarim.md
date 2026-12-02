# Sade Tasarım Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sitenin "yapay zekâ şablonu" görünümünü sade, elle yapılmış hissi veren bir görünüme çevirmek; hiçbir özelliği kaybetmeden.

**Architecture:** Statik site (derleme yok). Görünüş `static/css/style.css` içindeki CSS değişkenleri ve sınıflarla, ana sayfa yapısı `static/js/app.js` içindeki `home()` / `card()` ile üretiliyor. Değişiklik bu iki dosyada + birkaç renk sabitinde. Araç mantığına (`tools.js`, `ops.js`, `editor.js` davranışı) dokunulmaz.

**Tech Stack:** Düz HTML/CSS/ES modülleri. Doğrulama: scratchpad'de Playwright (Node) duman testi + ekran görüntüleri.

**Spec:** `docs/superpowers/specs/2026-12-02-sade-tasarim-design.md`

## Global Constraints

- Vurgu rengi açık tema `#2f5d8a`; koyu tema daha açık tonu (`#7fa8d1` civarı). Hover bir ton koyusu.
- Köşe yarıçapı `--radius: 6px`; kart/arama gölgeleri kaldırılır (`--shadow` yalnızca modal/toast/çekmecede kalır).
- Kaldırılanlar: `.grad` geçişli başlık, `Yeni` rozetleri (`NEW` kümesi + `.badge`), `.chips` popüler çipleri (`POPULAR`), `.why` kutuları, `.card:hover` yükselmesi, `.card.featured` geçişi.
- Korunanlar: 26 aracın hepsi kenar çubuğunda ve ana sayfada; arama + Enter ile ilk sonuca gitme; tema seçici; mobil çekmece; PWA; editör.
- Metinler düz Türkçe; ünlem, "her şey", "tamamen ücretsiz" gibi reklam dili yok.
- `sw.js` `VERSION` artırılır ki kurulu PWA'lar yeni CSS'i alsın.

## Review Focus

- Koyu tema: yeni renklerin okunurluğu (liste, seçili menü, birincil düğme). → Task 3 ekran görüntüsü koyu temada.
- Dar ekran (≤640px): liste satırları taşmasın, arama tam genişlik. → Task 3 mobil ekran görüntüsü.
- Arama boş sonuç: "bulunamadı" mesajı hâlâ görünür ve grup başlıkları gizlenir. → Task 3 testi.
- Editör ve araç sayfası: `.tool-icon`, `.btn.primary`, `.selbox` yeni renklerle bozulmadan çizilir. → Task 3 rota taraması + ekran görüntüsü.
- Eski önbellek: `sw.js` sürümü artmazsa kullanıcı eski görünümü görür. → Task 2 adımı.

---

### Task 1: Ana sayfa yapısı (`app.js`)

**Files:**
- Modify: `static/js/app.js` (`POPULAR`, `NEW`, `card()`, `home()`)

**Interfaces:**
- Produces: ana sayfa DOM'u — `.home > .intro` (h1 + p + `.search-wrap`), her grup `section.tool-group > h2 + ul.tool-list > li > a.tool-row[data-id]` (`.tool-row-title`, `.tool-row-desc`), `p.empty`, `p.home-note`, `footer.site-foot`. Arama mantığı `.tool-row` üzerinde çalışır.

- [ ] **Step 1:** `POPULAR` ve `NEW` sabitlerini ve kullanımlarını sil.
- [ ] **Step 2:** `card(id)` → `row(id)`: `<li><a class="tool-row" href="#id" data-id="id"><span class="tool-row-title">Başlık</span><span class="tool-row-desc">Açıklama</span></a></li>`. Simge yok.
- [ ] **Step 3:** `home()` içinde: başlık `h1` = `PDF araçları`; alt metin = `Dosyalarınız tarayıcınızda işlenir, hiçbir sunucuya yüklenmez. Hesap gerekmez.`; arama yer tutucusu = `Araç ara (birleştir, word, imza…)`. `.chips` ve `.why` kaldırılır; yerine liste sonrası tek `p.home-note`: `Site bir kez açıldıktan sonra internetsiz de çalışır; telefonda ana ekrana ekleyebilirsiniz.` Alt bilgi aynı kalır.
- [ ] **Step 4:** Arama ve Enter işleyicisini `.card` yerine `.tool-row` seçicisiyle çalışacak şekilde güncelle (gizleme `li` üzerinde).
- [ ] **Step 5:** Commit: `git commit -m "Ana sayfa: kart ızgarası yerine sade liste, rozet/çip/kutu kaldırıldı"`

### Task 2: Stil ve renkler (`style.css`, renk sabitleri, `sw.js`)

**Files:**
- Modify: `static/css/style.css` (değişkenler satır ~15-52, ana sayfa bölümü ~105-137, araç başlığı ~141-145, `.preview-rect`/`.linebox` sabit mor rgba'ları)
- Modify: `index.html:9` (`theme-color` → `#2f5d8a`), `static/manifest.webmanifest` (`theme_color` → `#2f5d8a`, `background_color` → yeni `--bg`)
- Modify: `sw.js:3` (`VERSION = 'v4'`)

**Interfaces:**
- Consumes: Task 1'deki sınıflar (`.intro`, `.tool-list`, `.tool-row`, `.tool-row-title`, `.tool-row-desc`, `.home-note`).

- [ ] **Step 1:** Değişkenler: açık `--bg #f7f7f5`, `--panel #fff`, `--border #e2e2dd`, `--text #1d1d1b`, `--muted #6a6a66`, `--accent #2f5d8a`, `--accent-hover #264d73`, `--accent-soft #e8eef5`, `--accent-text #2f5d8a`, `--radius 6px`. Koyu tema karşılıkları nötr griler + `--accent #7fa8d1`. Her iki koyu blok (media + `[data-theme=dark]`) aynı değerleri alır.
- [ ] **Step 2:** `.grad`, `.chips/.chip`, `.badge`, `.why/.why-item`, `.cards/.card*` kurallarını sil; `.tool-list` (liste stili yok, iki sütun ≥861px, tek sütun altı), `.tool-row` (alt çizgi ayraç, hover'da yalnızca başlık rengi `--accent-text`; yükselme/gölge yok), `.intro` (sola hizalı, h1 ~28px, `letter-spacing` normal) ekle. `.search` gölgesiz.
- [ ] **Step 3:** `.tool-icon` ve editör karşılama `.feature` kutusu: arka plansız, 32px simge, `--muted` renk. `.dropzone` kesikli çizgi 1px. Gömülü mor rgba'lar (`91,91,214`, `#5b5bd6`) vurgu tonuna (`47,93,138` / `#2f5d8a`) çevrilir.
- [ ] **Step 4:** `index.html`, manifest, `sw.js` sabitleri.
- [ ] **Step 5:** Commit: `git commit -m "Sade renk paleti ve düz stil; sw sürümü v4"`

### Task 3: Doğrulama (scratchpad, commit edilmez)

**Files:**
- Create: `<scratchpad>/smoke.mjs` (Playwright, Node)

- [ ] **Step 1:** `python3 -m http.server 8765` ile siteyi sun (arka planda).
- [ ] **Step 2:** `smoke.mjs` şunları doğrular, hepsi geçmeli:
  - `#home`: `.nav-item` sayısı 27, `.tool-row` sayısı 26, `.badge`/`.chip`/`.why`/`.grad` sayısı 0.
  - Aramaya `birleştir` yaz → görünür `.tool-row` ≥1 ve ilki `merge`; Enter → `location.hash === '#merge'`.
  - Aramaya `zzzz` → `.empty` görünür, tüm `section.tool-group` gizli.
  - `ALL` içindeki her rota (`#editor`, `#merge`, …) açılır, sayfa hatası (`pageerror`) yok.
  - Tema düğmesi `dark` → `html[data-theme=dark]`.
  - Ekran görüntüleri: ana sayfa açık/koyu 1280px, ana sayfa 390px mobil, `#merge`, `#editor`.
- [ ] **Step 3:** Ekran görüntülerine bak; Review Focus maddelerini gözle kontrol et.
- [ ] **Step 4:** Sorun varsa ilgili task'ta düzelt, tekrar çalıştır.
