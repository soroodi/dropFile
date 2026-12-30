(function () {
  var root = document.documentElement;

  // Theme (before first paint, so there is no flash of the wrong theme).
  // Dark is the default; light is only used when the visitor picks it.
  try {
    var stored = localStorage.getItem('dropfile:theme');
    var theme = stored === 'light' || stored === 'dark' ? stored : 'dark';
    root.setAttribute('data-theme', theme);
  } catch (_error) {
    root.setAttribute('data-theme', 'dark');
  }

  // Language + direction: English (LTR) is the default; Persian (RTL) is only
  // used when it has been explicitly selected and saved.
  var lang = 'en';
  try {
    var savedLang = localStorage.getItem('dropfile:lang');
    if (savedLang === 'fa' || savedLang === 'en') lang = savedLang;
  } catch (_error) {
    // Storage may be blocked; keep the English default.
  }
  root.setAttribute('lang', lang);
  root.setAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr');

  // Android TV build (10-foot UI): the TV WebView sends a DropFileHostTV token,
  // so mark the document before first paint and let CSS/JS switch to TV mode.
  try {
    if (/DropFileHostTV/i.test(navigator.userAgent || '')) {
      root.classList.add('tv-ui');
    }
  } catch (_error) {
    // Ignore environments without a usable user agent.
  }

  // Disable zoom on phones: pinch zoom and double-tap zoom break the
  // responsive layout. Single-finger scrolling still works normally.
  var prevent = function (event) {
    if (event.cancelable) event.preventDefault();
  };
  document.addEventListener('gesturestart', prevent, { passive: false });
  document.addEventListener('gesturechange', prevent, { passive: false });
  document.addEventListener('gestureend', prevent, { passive: false });
  document.addEventListener(
    'touchmove',
    function (event) {
      if (event.touches && event.touches.length > 1) prevent(event);
    },
    { passive: false }
  );
  document.addEventListener(
    'wheel',
    function (event) {
      if (event.ctrlKey) prevent(event);
    },
    { passive: false }
  );
  document.addEventListener('dblclick', prevent, { passive: false });
})();
