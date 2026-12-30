// Tiny history-based router for dropFile. No framework, no build step.
import { initGlobalUI, $, h, icon, refreshNetworkPill, closeTopModal } from './core.js';
import { t } from './i18n.js';
import { renderHome } from './home.js';
import { renderSender } from './sender.js';
import { renderReceiverLanding, renderReceiverJoin } from './receiver.js';
import { initTvUi, scheduleTvFocus } from './tv.js';

const app = $('#app');

let cleanupView = null;
let backHandler = null;
let routeSeq = 0;
let currentPath = '';

function parseRoute(pathname) {
  let path = String(pathname || '/').replace(/\/+$/, '') || '/';
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path if it is not valid percent-encoding.
  }

  if (path === '/' || path === '/index.html') return { name: 'home', path: '/' };
  if (path === '/send') return { name: 'send', path: '/send' };
  if (path === '/receive') return { name: 'receive', path: '/receive' };
  if (path === '/r') return { name: 'receive-alias', path: '/receive' };

  const roomMatch = path.match(/^\/r\/([^/]+)$/i);
  if (roomMatch) return { name: 'room', code: roomMatch[1], path: `/r/${roomMatch[1].toUpperCase()}` };

  return { name: 'not-found', path: pathname };
}

function setMetaTitle(title) {
  document.title = title || t('meta.title');
}

function runCleanup() {
  backHandler = null;
  if (typeof cleanupView === 'function') {
    try {
      cleanupView();
    } catch {
      // A failing cleanup must never block the next view.
    }
  }
  cleanupView = null;
}

function renderNotFound(root) {
  const page = h('section', { class: 'center-stage' },
    h('div', { class: 'card message-card' },
      h('div', { class: 'message-icon message-icon-warn' }, icon('qr')),
      h('h1', { class: 'message-title' }, t('notFound.title')),
      h('p', { class: 'message-text' }, t('notFound.text')),
      h('div', { class: 'message-actions' },
        h('a', { class: 'btn btn-primary btn-lg', href: '/', dataset: { link: '' } }, icon('send'), t('common.home')),
        h('a', { class: 'btn btn-ghost btn-lg', href: '/receive', dataset: { link: '' } }, icon('scan'), t('common.joinRoom'))
      )
    )
  );
  root.replaceChildren(page);
}

const ROUTES = {
  home: {
    title: () => t('meta.title'),
    render(root) {
      renderHome(root);
    }
  },
  send: {
    title: () => t('route.sendTitle'),
    render(root, ctx) {
      return renderSender(root, ctx);
    }
  },
  receive: {
    title: () => t('route.receiveTitle'),
    render(root, ctx) {
      return renderReceiverLanding(root, ctx);
    }
  },
  room: {
    title: () => t('route.roomTitle'),
    render(root, ctx, route) {
      return renderReceiverJoin(root, ctx, route.code);
    }
  },
  'not-found': {
    title: () => t('route.notFoundTitle'),
    render(root) {
      renderNotFound(root);
    }
  }
};

const routeContext = {
  navigate,
  setBackHandler(handler) {
    backHandler = typeof handler === 'function' ? handler : null;
  }
};

function renderRoute({ focus = false } = {}) {
  const seq = ++routeSeq;
  const route = parseRoute(window.location.pathname);
  currentPath = window.location.pathname + window.location.search;

  runCleanup();
  window.scrollTo(0, 0);

  if (route.name === 'receive-alias') {
    window.history.replaceState({}, '', '/receive');
    const aliasRoute = parseRoute('/receive');
    const def = ROUTES[aliasRoute.name];
    setMetaTitle(def.title());
    const maybeCleanup = def.render(app, routeContext, aliasRoute);
    cleanupView = seq === routeSeq && typeof maybeCleanup === 'function' ? maybeCleanup : null;
    scheduleTvFocus();
    return;
  }

  const def = ROUTES[route.name] || ROUTES['not-found'];
  setMetaTitle(def.title());

  let maybeCleanup = null;
  try {
    maybeCleanup = def.render(app, routeContext, route);
  } catch (error) {
    console.error('[dropFile] view render failed', error);
    app.replaceChildren(
      h('section', { class: 'center-stage' },
        h('div', { class: 'card message-card' },
          h('div', { class: 'message-icon message-icon-warn' }, icon('alert')),
          h('h1', { class: 'message-title' }, t('app.crashTitle')),
          h('p', { class: 'message-text' }, t('app.crashText')),
          h('div', { class: 'message-actions' },
            h('button', { class: 'btn btn-primary btn-lg', type: 'button', onClick: () => window.location.reload() }, icon('refresh'), t('app.reload'))
          )
        )
      )
    );
  }

  // A view can trigger navigation while rendering; only keep its cleanup if it is still current.
  cleanupView = seq === routeSeq && typeof maybeCleanup === 'function' ? maybeCleanup : null;

  if (focus) {
    try {
      app.focus({ preventScroll: true });
    } catch {
      // Ignore focus errors.
    }
  }
  scheduleTvFocus();
}

function navigate(path, { replace = false } = {}) {
  let target;
  try {
    target = new URL(path, window.location.origin);
  } catch {
    return;
  }
  if (target.origin !== window.location.origin) {
    window.location.href = path;
    return;
  }
  const next = target.pathname + target.search + target.hash;
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (next === current) {
    renderRoute();
    return;
  }
  if (replace) window.history.replaceState({}, '', next);
  else window.history.pushState({}, '', next);
  renderRoute({ focus: true });
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented) return;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

  const anchor = event.target instanceof Element ? event.target.closest('a[data-link]') : null;
  if (!anchor) return;
  if (anchor.target && anchor.target !== '_self') return;
  if (anchor.hasAttribute('download')) return;

  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#') || /^(mailto:|tel:|javascript:)/i.test(href)) return;

  let url;
  try {
    url = new URL(href, window.location.href);
  } catch {
    return;
  }
  if (url.origin !== window.location.origin) return;

  event.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});

window.addEventListener('popstate', () => {
  renderRoute();
});

// The Android host app calls this from its hardware/gesture back button
// (MainActivity.onBackPressed). It returns 'handled' when the page dealt with
// the press (closed a dialog, asked to close the room, navigated) or 'exit'
// when the app itself should close (home / the host's main setup screen).
window.__dropfileBack = function () {
  // 1. An open dialog or preview closes first (like Escape).
  if (closeTopModal('back')) return 'handled';

  // 2. The host flow gets a chance to confirm closing its room.
  const route = parseRoute(window.location.pathname);
  if (route.name === 'send' && typeof backHandler === 'function') {
    try {
      const result = backHandler();
      if (result === 'exit' || result === 'handled') return result;
    } catch (error) {
      console.error('[dropFile] back handler failed', error);
    }
  }

  // 3. Home and the host setup page are the app's main screen: back closes the app.
  if (route.name === 'home' || route.name === 'send') return 'exit';

  // 4. Any other page (guest pages opened in the host WebView) returns to the host's main screen.
  navigate('/send');
  return 'handled';
};

// Switching between Persian and English re-renders the current view; stored
// room sessions (host in sessionStorage, guest in localStorage) let an active
// room resume in the new language.
window.addEventListener('dropfile:langchange', () => {
  renderRoute();
});

// Refresh the network pill when the tab becomes visible again (the host may
// have joined Wi-Fi after the page was opened).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refreshNetworkPill();
});

initGlobalUI();
initTvUi();
renderRoute();

// A small debug/automation surface: lets tests wait until the first view rendered.
window.__dropfileReady = true;
if (currentPath) document.documentElement.dataset.route = parseRoute(window.location.pathname).name;
