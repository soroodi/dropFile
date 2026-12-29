(function () {
  var root = document.documentElement;

  // Theme (before first paint, so there is no flash of the wrong theme).
  try {
    var stored = localStorage.getItem('dropfile:theme');
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var theme = stored === 'light' || stored === 'dark' ? stored : prefersDark ? 'dark' : 'light';
    root.setAttribute('data-theme', theme);
  } catch (_error) {
    root.setAttribute('data-theme', 'light');
  }

  // Language + direction (Persian RTL / English LTR), before first paint.
  var lang = null;
  try {
    var savedLang = localStorage.getItem('dropfile:lang');
    if (savedLang === 'fa' || savedLang === 'en') lang = savedLang;
  } catch (_error) {
    // Storage may be blocked; fall through to the browser language.
  }
  if (!lang) {
    var languages = [];
    try {
      if (navigator.languages && navigator.languages.length) languages = Array.prototype.slice.call(navigator.languages);
      if (navigator.language) languages.push(navigator.language);
    } catch (_error) {
      // Ignore.
    }
    for (var i = 0; i < languages.length; i += 1) {
      var tag = String(languages[i] || '').toLowerCase();
      if (tag === 'fa' || tag.indexOf('fa-') === 0) {
        lang = 'fa';
        break;
      }
      if (tag === 'en' || tag.indexOf('en-') === 0) {
        lang = 'en';
        break;
      }
    }
  }
  if (!lang) lang = 'fa';
  root.setAttribute('lang', lang);
  root.setAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr');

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
