// Android TV remote (D-pad) support: spatial focus navigation, a clearly visible
// focus ring and sensible default focus after every view change. Everything here
// is active only when <html> has the "tv-ui" class, which theme-init.js adds from
// the DropFileHostTV user agent of the TV build.

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

export function isTvUi() {
  return document.documentElement.classList.contains('tv-ui');
}

function isVisible(el) {
  if (!el || !el.isConnected || el.hidden) return false;
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const rect = el.getBoundingClientRect();
  return rect.width >= 2 && rect.height >= 2;
}

function activeScope() {
  const modals = document.querySelectorAll('#modalRoot .modal-backdrop');
  return modals.length ? modals[modals.length - 1] : document;
}

function focusableIn(scope) {
  return Array.from(scope.querySelectorAll(FOCUSABLE)).filter(isVisible);
}

function focusElement(el) {
  if (!el) return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    try {
      el.focus();
    } catch {
      return false;
    }
  }
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch {
    // Ignore scroll errors.
  }
  return true;
}

function isEditable(el) {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return ['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(type);
  }
  return false;
}

function center(rect) {
  return { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
}

function overlap(aStart, aEnd, bStart, bEnd) {
  return Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
}

/** Picks the best focus target in `direction` from `current` (spatial navigation). */
function findNext(direction, current, items) {
  const cr = current.getBoundingClientRect();
  const cc = center(cr);
  let best = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const c = center(r);
    let along;
    let across;
    let aligned;
    if (direction === 'down' || direction === 'up') {
      along = direction === 'down' ? c.y - cc.y : cc.y - c.y;
      across = Math.abs(c.x - cc.x);
      aligned = overlap(cr.left, cr.right, r.left, r.right) > 0;
    } else {
      along = direction === 'right' ? c.x - cc.x : cc.x - c.x;
      across = Math.abs(c.y - cc.y);
      aligned = overlap(cr.top, cr.bottom, r.top, r.bottom) > 0;
    }
    if (along <= 4) continue;
    const score = along + across * (aligned ? 0.6 : 2.4) + (aligned ? 0 : 60);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function focusDefault() {
  if (!isTvUi()) return;
  const scope = activeScope();
  const active = document.activeElement;
  if (active && active !== document.body && isVisible(active) && scope.contains(active)) return;
  const items = focusableIn(scope);
  if (!items.length) return;
  const app = document.getElementById('app');
  const inApp = (el) => !app || app.contains(el);
  const preferred =
    items.find((el) => el.hasAttribute('data-tv-autofocus')) ||
    items.find((el) => el.classList.contains('btn-primary') && inApp(el)) ||
    items.find(inApp) ||
    items[0];
  focusElement(preferred);
}

/** Re-focuses the default control of the current view after it was (re)rendered. */
export function scheduleTvFocus() {
  if (!isTvUi()) return;
  requestAnimationFrame(() => focusDefault());
}

function onKeyDown(event) {
  if (!isTvUi() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  let direction = null;
  if (event.key === 'ArrowUp' || event.key === 'Up') direction = 'up';
  else if (event.key === 'ArrowDown' || event.key === 'Down') direction = 'down';
  else if (event.key === 'ArrowLeft' || event.key === 'Left') direction = 'left';
  else if (event.key === 'ArrowRight' || event.key === 'Right') direction = 'right';
  if (!direction) return;

  const target = event.target instanceof HTMLElement ? event.target : null;
  // In text fields left/right keep editing the text; up/down leave the field.
  if (isEditable(target) && (direction === 'left' || direction === 'right')) return;

  const items = focusableIn(activeScope());
  if (!items.length) return;

  let current = document.activeElement;
  if (!current || current === document.body || !items.includes(current)) current = null;

  let next;
  if (!current) {
    next = items.find((el) => el.classList.contains('btn-primary')) || items[0];
  } else {
    next = findNext(direction, current, items);
  }
  event.preventDefault();
  event.stopPropagation();
  if (next) focusElement(next);
}

function onFocusIn(event) {
  if (!isTvUi()) return;
  const el = event.target instanceof HTMLElement ? event.target : null;
  if (!el) return;
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch {
    // Ignore scroll errors.
  }
}

function onFocusOut() {
  if (!isTvUi()) return;
  // When a focused element is removed (for example the item list re-renders),
  // restore a sensible target so the remote never ends up with nothing focused.
  setTimeout(() => {
    if (!isTvUi()) return;
    const active = document.activeElement;
    if (!active || active === document.body) focusDefault();
  }, 0);
}

// Called by the native Android TV host as a fallback when the WebView does not
// translate the remote's center/OK key into a click on the focused control.
window.__dropfileTvActivate = function () {
  const el = document.activeElement;
  if (!el || el === document.body || !(el instanceof HTMLElement)) return false;
  if (isEditable(el)) return false;
  if (typeof el.click === 'function') {
    el.click();
    return true;
  }
  return false;
};

export function initTvUi() {
  if (!isTvUi()) return;
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  // Dialogs are created after the page renders; move focus into them as soon as
  // they open (and back to the page when they close).
  const modalRoot = document.getElementById('modalRoot');
  if (modalRoot && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      requestAnimationFrame(() => {
        if (!isTvUi()) return;
        const scope = activeScope();
        const active = document.activeElement;
        if (scope === document) {
          if (!active || active === document.body) focusDefault();
        } else if (!active || active === document.body || !scope.contains(active)) {
          focusDefault();
        }
      });
    }).observe(modalRoot, { childList: true });
  }
  focusDefault();
}
