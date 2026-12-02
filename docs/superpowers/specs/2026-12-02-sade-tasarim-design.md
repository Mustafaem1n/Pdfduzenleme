# Sade tasarım: "yapay zekâ yapmış gibi" görünümden kurtulma

## Amaç ve neden
Site şu an hazır bir yapay zekâ/şablon çıktısı gibi görünüyor. Hedef: sade, normal, elle yapılmış hissi veren bir ön yüz. Sadece görünüş değişir.

## Hedefler
- Şablon işaretlerini kaldırmak: mor-pembe geçişli başlık, "Yeni" rozetleri, üzerine gelince yükselen kartlar, simgeli 3'lü "neden biz" kutuları, reklam dili.
- Tek, sakin bir vurgu rengi; az köşe yuvarlaklığı; neredeyse hiç gölge.
- Ana sayfada araçlar kart ızgarası yerine düz liste (başlık + tek satır açıklama), gruplar korunur.
- Metinler düz, gündelik Türkçe.

## Hedef dışı
- Kullanım akışı, yönlendirme, araçların davranışı, editörün işlevleri.
- Yeni logo, özel yazı tipi, yeni kimlik.

## Kesin olmaması gerekenler (anti-hedef)
- Hiçbir özellik kaybolmaz: 26 aracın tamamı, arama (Enter ile ilk sonuca gitme dahil), tema seçici (açık/sistem/koyu), mobil çekmece menü, PWA/çevrimdışı, editör araç çubuğu.
- Koyu tema ve mobil görünüm bozulmaz.

## Yaklaşımlar
1. **Sade yeniden boyama (seçilen)** — `style.css` + `app.js` içindeki ana sayfa kodu. Düşük risk, araçlara dokunmaz.
2. Baştan yeni görsel kimlik — daha özgün ama tüm sayfaları elden geçirmek gerekir, iş ve risk birkaç kat; "sade" isteğine de ters.
3. Sadece renk değişimi — yetersiz; yapay zekâ hissini asıl veren metin ve kart düzeni kalır.

Kullanıcı 1'i seçti.

## Benim verdiğim kararlar (düzeltilebilir)
- Vurgu rengi: koyu lacivert/mürekkep mavisi (~`#2f5d8a`), koyu temada daha açık tonu. `theme-color` ve manifest buna göre güncellenir.
- Köşe yarıçapı ~6px, gölgeler kaldırılır ya da tek ince çizgiye iner.
- Ana sayfa başlığı: düz bir cümle (ör. "PDF araçları" + "Dosyalarınız tarayıcınızda işlenir, hiçbir yere yüklenmez."). Popüler araç çipleri kaldırılır (araçlar zaten listede ve aramada). "Neden biz" kutuları tek satırlık bir nota iner.
- Araç sayfalarında büyük renkli simge kutusu küçülür/sadeleşir; düzen aynı kalır.
- Editörde yalnızca renk/köşe/gölge değişkenlerinin etkisi görülür, yapı değişmez.

## Kurucuya kalan
- Liste satırlarının tam ölçüleri, boşluklar, hover durumu.
- Metinlerin son hâli, yukarıdaki tona uyarak.
