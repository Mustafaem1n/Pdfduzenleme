/* Modül olmayan, en eski tarayıcılarda da çalışan başlangıç betiği (ES5).
   1) Kayıtlı temayı sayfa çizilmeden uygular (beyaz/siyah yanıp sönmeyi önler)
   2) Uygulama açılamazsa kullanıcıya anlaşılır bir mesaj gösterir */
(function () {
  try {
    var t = localStorage.getItem('pdfed.theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) {}

  function fail(msg) {
    var el = document.getElementById('boot-msg');
    if (!el) return;
    el.className = 'boot-msg error';
    el.innerHTML = msg;
  }
  window.__bootFail = fail;
  var OLD = '<b>Tarayıcınız bu siteyi çalıştıramıyor.</b><br>Lütfen Chrome, Edge, Firefox veya Safari\'nin güncel bir sürümünü kullanın.';
  window.addEventListener('load', function () {
    setTimeout(function () { if (!window.__appReady) fail(OLD); }, 8000);
  });
  window.addEventListener('error', function (e) {
    if (!window.__appReady && e && e.message && /SyntaxError|Unexpected token|import/i.test(e.message)) fail(OLD);
  });
})();
