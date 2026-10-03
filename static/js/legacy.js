/* Yalnızca ES modüllerini desteklemeyen çok eski tarayıcılarda (ör. Internet Explorer) çalışır. */
(function () {
  window.__appReady = false;
  var f = window.__bootFail;
  if (f) f('<b>Tarayıcınız çok çok çokeski.</b><br>Bu siteyi kullanmak için Chrome, Edge, Firefox veya Safari\'nin güncel bir sürümünü yükleyin.');
})();
