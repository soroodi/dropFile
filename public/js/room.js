// Shared room view used by BOTH participants after pairing. A room is a
// two-way session: each side gets the same composer (text + files) and the
// same live list of everything shared in the room, with copy/download/preview.
import {
  h,
  icon,
  api,
  createRoomSocket,
  toast,
  confirmDialog,
  copyText,
  setChildren,
  spinner,
  formatBytes,
  formatLimitLabel,
  faNum,
  formatClock,
  deviceIconForType,
  categoryLabel,
  playChime,
  haptic,
  openModal,
  fileTile
} from './core.js';
import { t, getLang } from './i18n.js';

function truncateLabel(text, max = 36) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function isFatalSocketError(message) {
  return ['ROOM_NOT_FOUND', 'UNAUTHORIZED', 'ROOM_CLOSED'].includes(message);
}

function isFatalApiError(error) {
  return Boolean(
    error &&
      (error.status === 404 ||
        error.status === 401 ||
        ['ROOM_NOT_FOUND', 'UNAUTHORIZED', 'ROOM_CLOSED'].includes(error.code))
  );
}

/**
 * Mounts the shared room UI.
 *
 * @param {object} options
 * @param {HTMLElement} options.root        Where the view is rendered.
 * @param {string} options.token            This participant's token (host or guest).
 * @param {'host'|'guest'} options.role     Used only for labels ("you" vs peer).
 * @param {object} options.room             Room state from GET /pair response.
 * @param {object[]} options.items          Items from the same response.
 * @param {object} options.limits           Upload limits from the same response.
 * @param {(info: {reason: string, byMe: boolean, lost: boolean}) => void} options.onClosed
 * @returns {{ destroy: () => void }}
 */
export function mountRoom({ root, token, role, room: initialRoom, items: initialItems, limits: initialLimits, onClosed }) {
  let destroyed = false;
  let socket = null;
  let heartbeat = null;
  let socketConnected = false;

  let room = initialRoom;
  let items = Array.isArray(initialItems) ? [...initialItems].reverse() : []; // newest first
  let limits = initialLimits || {};
  let filter = 'all';
  let unread = 0;

  let previewModal = null;
  let closing = false;
  let sendingText = false;

  let uploads = []; // { id, file, status: queued|uploading|error, progress, xhr, error }
  let uploadSeq = 0;
  let uploadToastNames = [];
  let uploadToastTimer = null;

  let incomingQueue = [];
  let incomingFlushId = null;

  const timers = new Set();
  const downloadedIds = new Set();
  let refs = {};

  // -------------------------------------------------------------------------
  // Timers & lifecycle
  // -------------------------------------------------------------------------
  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!destroyed) fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function clearLater(id) {
    if (id === null || id === undefined) return;
    clearTimeout(id);
    timers.delete(id);
  }

  function teardownSocket() {
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    socketConnected = false;
  }

  function abortUploads() {
    const list = [...uploads];
    uploads = [];
    for (const entry of list) {
      if (!entry.xhr) continue;
      const xhr = entry.xhr;
      entry.xhr = null;
      try {
        xhr.abort();
      } catch {
        // Ignore abort errors.
      }
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (previewModal) {
      const modal = previewModal;
      previewModal = null;
      modal.close('route');
    }
    teardownSocket();
    abortUploads();
    document.removeEventListener('paste', onDocumentPaste);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    for (const id of [...timers]) clearTimeout(id);
    timers.clear();
    if (uploadToastTimer) {
      clearTimeout(uploadToastTimer);
      uploadToastTimer = null;
    }
    document.title = t('meta.title');
  }

  /** Leaves the room view and hands control back to the parent view. */
  function finish(reason, { byMe = false, lost = false } = {}) {
    if (destroyed) return;
    const callback = onClosed;
    destroy();
    if (typeof callback === 'function') callback({ reason, byMe, lost });
  }

  function refreshTitle() {
    document.title = unread > 0 ? t('room.unreadTitle', { n: faNum(unread) }) : t('room.title');
  }

  function onVisibilityChange() {
    if (!document.hidden && unread > 0) {
      unread = 0;
      refreshTitle();
    }
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  function actorName() {
    const me = role === 'host' ? room?.host : room?.guest;
    return (me && me.name) || '';
  }

  function peerInfo() {
    const person = room ? (role === 'host' ? room.guest : room.host) : null;
    return person || { name: t('device.other'), type: t('common.deviceFallback'), online: false };
  }

  function currentMaxText() {
    return limits?.maxTextLength || 50_000;
  }

  // -------------------------------------------------------------------------
  // Live updates
  // -------------------------------------------------------------------------
  function connectSocket() {
    teardownSocket();
    const current = createRoomSocket({ roomCode: room.code, token });
    socket = current;

    current.on('connect', () => {
      if (destroyed || socket !== current) return;
      socketConnected = true;
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = setInterval(() => {
        if (socket && socket.connected) socket.emit('room:touch');
      }, 45_000);
      updateConnectionBanner();
      processQueue();
    });

    current.on('disconnect', () => {
      if (destroyed || socket !== current) return;
      socketConnected = false;
      updateConnectionBanner();
    });

    current.on('connect_error', (error) => {
      if (destroyed || socket !== current) return;
      socketConnected = false;
      const message = error && error.message;
      if (isFatalSocketError(message)) {
        const reason = message === 'UNAUTHORIZED' ? 'expired' : 'closed';
        finish(reason, { lost: true });
        return;
      }
      updateConnectionBanner();
    });

    current.on('room:snapshot', (snapshot) => {
      if (destroyed || socket !== current || !snapshot || !snapshot.room) return;
      const previousIds = new Set(items.map((item) => item.id));
      room = snapshot.room;
      if (snapshot.limits) limits = snapshot.limits;
      items = Array.isArray(snapshot.items) ? [...snapshot.items].reverse() : [];
      updateLimitHints();
      updatePresenceUI();
      renderItems();
      const fresh = items.filter((item) => !previousIds.has(item.id));
      if (fresh.length) notifyIncoming(fresh);
    });

    current.on('peer:presence', (payload) => {
      if (destroyed || socket !== current || !room || !payload) return;
      if (payload.role !== 'host' && payload.role !== 'guest') return;
      if (payload.role === role) return; // our own other tab: nothing to show
      const person = room[payload.role];
      if (person) room[payload.role] = { ...person, online: Boolean(payload.online) };
      updatePresenceUI();
    });

    current.on('item:new', (item) => {
      if (destroyed || socket !== current || !item || !item.id) return;
      if (items.some((existing) => existing.id === item.id)) return;
      items.unshift(item);
      renderItems();
      focusIncomingTv(item);
      notifyIncoming(item);
    });

    current.on('room:closed', (payload) => {
      if (destroyed || socket !== current) return;
      // The server broadcasts room:closed to everyone, including the side that
      // just pressed "پایان اتاق"; `closing` tells those two cases apart.
      finish(payload && payload.reason === 'expired' ? 'expired' : 'closed', { byMe: closing });
    });

    current.connect();
  }

  // Items shared by the other device are batched into one summary toast (plus
  // one chime) so a burst of files does not stack a dozen notifications.
  function flushIncoming() {
    incomingFlushId = null;
    if (destroyed || !incomingQueue.length) return;
    const batch = incomingQueue;
    incomingQueue = [];
    const textCount = batch.filter((item) => item.kind === 'text').length;
    const fileCount = batch.length - textCount;
    let message;
    if (batch.length === 1) {
      message = textCount
        ? t('room.incomingText')
        : t('room.incomingFile', { name: truncateLabel(batch[0].name) });
    } else {
      const parts = [];
      if (fileCount) {
        parts.push(
          t(fileCount === 1 ? 'room.filePartOne' : 'room.filePartMany', { n: faNum(fileCount) })
        );
      }
      if (textCount) {
        parts.push(
          t(textCount === 1 ? 'room.textPartOne' : 'room.textPartMany', { n: faNum(textCount) })
        );
      }
      message = t('room.incomingBatch', {
        n: faNum(batch.length),
        parts: parts.join(t('room.partJoin'))
      });
    }
    toast(message, 'success', 3000);
    playChime();
    haptic(24);
  }

  function notifyIncoming(itemOrItems) {
    const list = (Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems]).filter(
      (item) => item && item.from?.role !== role
    );
    if (!list.length) return;
    for (const item of list) {
      incomingQueue.push(item);
      if (document.hidden) {
        unread += 1;
        refreshTitle();
      }
    }
    if (incomingFlushId === null) incomingFlushId = later(flushIncoming, 420);
  }

  function upsertItem(item, rerender = true) {
    if (!item || !item.id) return;
    const index = items.findIndex((existing) => existing.id === item.id);
    if (index >= 0) items[index] = { ...items[index], ...item };
    else items.unshift(item);
    if (rerender && !destroyed) renderItems();
  }

  // -------------------------------------------------------------------------
  // View
  // -------------------------------------------------------------------------
  function buildView() {
    const peer = peerInfo();

    const presencePill = h('span', { class: 'presence-pill', dataset: { state: 'offline' } },
      h('span', { class: 'presence-dot' }),
      h('span', { class: 'presence-label' }, t('room.offline'))
    );
    const presenceHint = h('p', { class: 'presence-hint' });
    const peerNameEl = h('h1', { class: 'conn-name', dir: 'auto' }, peer.name);

    const endButton = h('button', {
      class: 'btn btn-ghost btn-sm btn-danger-text end-room-btn',
      type: 'button',
      onClick: () => void closeRoom()
    }, icon('power'), t('room.endRoom'));

    const connectionBar = h('section', { class: 'connection-bar card' },
      h('div', { class: 'conn-who' },
        h('div', { class: 'avatar avatar-peer' }, icon(deviceIconForType(peer.type))),
        h('div', { class: 'conn-text' },
          h('span', { class: 'status-label' }, t('room.secureWith')),
          peerNameEl,
          h('p', { class: 'conn-sub' },
            peer.type,
            t('room.roomCodeInline'),
            h('code', { dir: 'ltr' }, room.displayCode)
          )
        )
      ),
      h('div', { class: 'conn-side' },
        h('div', { class: 'conn-side-top' }, presencePill, endButton),
        presenceHint
      )
    );

    const retrySocketButton = h('button', {
      class: 'btn btn-soft btn-sm',
      type: 'button',
      onClick: () => {
        if (destroyed || !room) return;
        connectSocket();
      }
    }, icon('refresh'), t('room.reconnect'));

    const netBanner = h('div', { class: 'net-banner', role: 'status', hidden: true },
      spinner(t('room.connectionLost')),
      retrySocketButton
    );

    // --- Text composer ---
    const maxTextLength = currentMaxText();
    const textInput = h('textarea', {
      class: 'textarea composer-text',
      id: 'textInput',
      rows: '5',
      maxlength: String(maxTextLength),
      placeholder: t('room.textPlaceholder'),
      'aria-label': t('room.textAria')
    });
    const charCount = h('span', { class: 'hint char-count' });
    const sendTextButton = h('button', { class: 'btn btn-primary btn-send-text', type: 'button' },
      icon('send'), t('room.sendText')
    );
    const updateCharCount = () => {
      const value = textInput.value;
      const max = currentMaxText();
      charCount.textContent = t('room.charCount', { n: faNum(value.length), max: faNum(max) });
      charCount.classList.toggle('near-limit', value.length > max * 0.9);
    };
    updateCharCount();
    textInput.addEventListener('input', updateCharCount);
    textInput.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void sendText();
      }
    });
    sendTextButton.addEventListener('click', () => void sendText());

    const textCard = h('section', { class: 'card compose-card compose-text-card' },
      h('div', { class: 'compose-head' },
        h('div', { class: 'compose-icon tone-blue' }, icon('text')),
        h('div', null,
          h('h2', null, t('room.textTitle')),
          h('p', null, t('room.textDesc'))
        )
      ),
      textInput,
      h('div', { class: 'compose-foot' },
        charCount,
        sendTextButton
      )
    );

    // --- File composer ---
    const fileInput = h('input', {
      type: 'file',
      id: 'fileInput',
      class: 'sr-only',
      multiple: true,
      'aria-label': t('room.fileInputAria')
    });
    const dropZone = h('label', { class: 'drop-zone', for: 'fileInput', tabindex: '0', role: 'button' },
      h('span', { class: 'drop-icon' }, icon('imagePlus')),
      h('span', { class: 'drop-title' }, t('room.dropTitle')),
      h('span', { class: 'drop-sub' }, t('room.dropSub')),
      fileInput
    );
    const limitHint = h('p', { class: 'file-limit-hint hint' });

    fileInput.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      enqueueFiles(files);
    });
    // Reachable with the TV remote: OK/Enter on the focused drop zone opens the picker.
    dropZone.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      fileInput.click();
    });
    for (const eventName of ['dragenter', 'dragover']) {
      dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        dropZone.classList.add('is-dragging');
      });
    }
    dropZone.addEventListener('dragleave', (event) => {
      if (event.target === dropZone || !dropZone.contains(event.relatedTarget)) dropZone.classList.remove('is-dragging');
    });
    dropZone.addEventListener('drop', (event) => {
      event.preventDefault();
      dropZone.classList.remove('is-dragging');
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files || []) : [];
      enqueueFiles(files);
    });

    const fileCard = h('section', { class: 'card compose-card compose-file-card' },
      h('div', { class: 'compose-head' },
        h('div', { class: 'compose-icon tone-teal' }, icon('upload')),
        h('div', null,
          h('h2', null, t('room.fileTitle')),
          h('p', null, t('room.fileDesc'))
        )
      ),
      dropZone,
      limitHint
    );

    // --- Shared room items ---
    const statsEl = h('p', { class: 'received-stats' });
    const tabs = [
      { key: 'all', label: t('room.tabAll') },
      { key: 'text', label: t('room.tabText') },
      { key: 'file', label: t('room.tabFile') }
    ].map((tab) =>
      h('button', {
        class: 'filter-tab',
        type: 'button',
        dataset: { filter: tab.key },
        'data-tv-autofocus': tab.key === 'all',
        'aria-pressed': 'false',
        onClick: () => {
          filter = tab.key;
          renderItems();
        }
      }, h('span', null, tab.label), h('b', { class: 'tab-count' }, faNum(0)))
    );
    const queueList = h('div', { class: 'upload-queue', hidden: true });
    const listHost = h('div', { class: 'received-list' });

    const itemsCard = h('section', { class: 'card received-card room-items-card' },
      h('div', { class: 'received-head' },
        h('div', null,
          h('h2', null, t('room.itemsTitle')),
          statsEl
        ),
        h('div', { class: 'filter-tabs', role: 'group', 'aria-label': t('room.filterAria') }, ...tabs)
      ),
      queueList,
      listHost
    );

    // Order (mobile and desktop): room items first, then file sending, then text sending.
    const page = h('div', { class: 'sender-page room-page shared-room' },
      connectionBar,
      netBanner,
      itemsCard,
      h('div', { class: 'compose-grid' }, fileCard, textCard)
    );

    root.replaceChildren(page);
    refs = {
      connectionBar,
      presencePill,
      presenceHint,
      peerNameEl,
      endButton,
      netBanner,
      textInput,
      charCount,
      sendTextButton,
      fileInput,
      dropZone,
      limitHint,
      statsEl,
      tabs: Array.from(page.querySelectorAll('.filter-tab')),
      queueList,
      listHost,
      updateCharCount
    };

    updateLimitHints();
    updatePresenceUI();
    updateConnectionBanner();
    renderItems();
    renderQueue();
  }

  function updateLimitHints() {
    if (refs.limitHint) {
      const maxSize = limits?.maxFileSize ? formatLimitLabel(limits.maxFileSize) : t('common.unknown');
      refs.limitHint.replaceChildren(
        icon('info'),
        h('span', null, t('room.limitHint', { size: maxSize }))
      );
    }
    if (refs.textInput && limits?.maxTextLength) {
      const max = String(limits.maxTextLength);
      if (refs.textInput.getAttribute('maxlength') !== max) refs.textInput.setAttribute('maxlength', max);
      if (refs.updateCharCount) refs.updateCharCount();
    }
  }

  function updatePresenceUI() {
    if (!room) return;
    const peer = peerInfo();
    const online = Boolean(peer.online);
    if (refs.peerNameEl) refs.peerNameEl.textContent = peer.name;
    if (refs.presencePill) {
      refs.presencePill.dataset.state = online ? 'online' : 'offline';
      const label = refs.presencePill.querySelector('.presence-label');
      if (label) label.textContent = online ? t('room.online') : t('room.offline');
    }
    if (refs.presenceHint) {
      refs.presenceHint.textContent = online
        ? t('room.presenceHintOnline', { name: peer.name })
        : t('room.presenceHintOffline');
    }
    if (refs.connectionBar) refs.connectionBar.dataset.online = online ? 'true' : 'false';
  }

  function updateConnectionBanner() {
    if (destroyed) return;
    if (refs.netBanner) refs.netBanner.hidden = socketConnected;
    if (refs.sendTextButton) refs.sendTextButton.disabled = sendingText || !socketConnected;
  }

  // -------------------------------------------------------------------------
  // Shared items list
  // -------------------------------------------------------------------------
  function itemsForFilter() {
    if (filter === 'text') return items.filter((item) => item.kind === 'text');
    if (filter === 'file') return items.filter((item) => item.kind === 'file');
    return items;
  }

  function updateFilterTabs() {
    if (!refs.tabs) return;
    const counts = {
      all: items.length,
      text: items.filter((item) => item.kind === 'text').length,
      file: items.filter((item) => item.kind === 'file').length
    };
    for (const tab of refs.tabs) {
      const key = tab.dataset.filter;
      tab.classList.toggle('is-active', key === filter);
      tab.setAttribute('aria-pressed', key === filter ? 'true' : 'false');
      const badge = tab.querySelector('.tab-count');
      if (badge) badge.textContent = faNum(counts[key] || 0);
    }
  }

  function renderItems() {
    updateFilterTabs();
    if (!refs.listHost) return;

    const fileItems = items.filter((item) => item.kind === 'file');
    const fileBytes = fileItems.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    if (refs.statsEl) {
      if (items.length) {
        const countKey = items.length === 1 ? 'room.statsOne' : 'room.statsMany';
        const filesPart = fileItems.length ? t('room.statsFiles', { size: formatBytes(fileBytes) }) : '';
        refs.statsEl.textContent = t(countKey, { n: faNum(items.length) }) + filesPart;
      } else {
        refs.statsEl.textContent = t('room.statsEmpty');
      }
    }

    const list = itemsForFilter();
    if (!list.length) {
      let title = t('room.emptyTitle');
      let text = t('room.emptyText');
      if (items.length && filter === 'text') {
        title = t('room.emptyTextFilter');
        text = t('room.emptyTextFilterText');
      } else if (items.length && filter === 'file') {
        title = t('room.emptyFileFilter');
        text = t('room.emptyFileFilterText');
      }
      refs.listHost.replaceChildren(
        h('div', { class: 'empty-state' },
          h('div', { class: 'empty-icon' }, icon('inbox')),
          h('h3', null, title),
          h('p', null, text)
        )
      );
      return;
    }

    refs.listHost.replaceChildren(
      h('div', { class: 'received-items' }, ...list.map((item) => renderItem(item)))
    );
  }

  // On Android TV a newly arrived item's main action (Copy text for texts,
  // Download for files) takes focus, so one OK press on the remote is enough.
  function focusIncomingTv(item) {
    if (!document.documentElement.classList.contains('tv-ui')) return;
    if (document.querySelector('#modalRoot .modal-backdrop')) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) return;
    requestAnimationFrame(() => {
      if (destroyed || !refs.listHost) return;
      const node = Array.from(refs.listHost.querySelectorAll('.received-item')).find(
        (el) => el.dataset.itemId === item.id
      );
      if (!node) return;
      const target = node.querySelector('.copy-btn, .download-btn, .preview-btn');
      if (!target) return;
      try {
        target.focus({ preventScroll: true });
      } catch {
        try {
          target.focus();
        } catch {
          return;
        }
      }
      try {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {
        // Ignore scroll errors.
      }
    });
  }

  function fromLabel(item) {
    if (!item.from) return '';
    if (item.from.role === role) return t('room.fromMe');
    return t('room.fromPeer', { name: truncateLabel(item.from.name || t('device.other'), 28) });
  }

  function renderItem(item) {
    const time = h('time', { class: 'item-time', datetime: new Date(item.at).toISOString() }, icon('clock'), formatClock(item.at));
    const mine = item.from?.role === role;
    const fromChip = item.from
      ? h('span', { class: `from-chip${mine ? ' is-mine' : ''}` }, fromLabel(item))
      : null;

    if (item.kind === 'text') {
      const length = item.length || item.text.length;
      const isLong = item.text.length > 480;
      const textBody = h('p', { class: `received-text${isLong ? ' is-collapsed' : ''}`, dir: 'auto' }, item.text);

      const copyButton = h('button', {
        class: 'btn btn-primary btn-sm copy-btn',
        type: 'button',
        onClick: async () => {
          const ok = await copyText(item.text);
          if (destroyed) return;
          if (ok) {
            toast(t('room.copiedToast'), 'success', 1800);
            setChildren(copyButton, icon('check'), t('common.copied'));
            copyButton.classList.add('is-done');
            haptic(12);
            later(() => {
              if (!copyButton.isConnected) return;
              setChildren(copyButton, icon('copy'), t('common.copyText'));
              copyButton.classList.remove('is-done');
            }, 1900);
          } else {
            toast(t('common.copyFailed'), 'error', 3600);
          }
        }
      }, icon('copy'), t('common.copyText'));

      let expandButton = null;
      if (isLong) {
        expandButton = h('button', {
          class: 'link-button expand-btn',
          type: 'button',
          onClick: () => {
            const collapsed = textBody.classList.toggle('is-collapsed');
            expandButton.textContent = collapsed ? t('room.expand') : t('room.collapse');
          }
        }, t('room.expand'));
      }

      return h('article', {
        class: 'item-card received-item received-text-item',
        dataset: { itemId: item.id, kind: 'text' }
      },
        h('div', { class: 'received-item-head' },
          h('div', { class: 'item-head-main' },
            h('span', { class: 'kind-badge kind-text' }, icon('text'), t('room.kindText')),
            fromChip
          ),
          time
        ),
        textBody,
        expandButton ? h('div', { class: 'received-expand' }, expandButton) : null,
        h('div', { class: 'received-item-foot' },
          h('span', { class: 'hint' }, t('room.characters', { n: faNum(length) })),
          copyButton
        )
      );
    }

    const downloadedChip = h('span', { class: 'downloaded-chip', hidden: !downloadedIds.has(item.id) },
      icon('check'), mine ? t('room.savedChip') : t('room.downloadedChip')
    );

    const downloadLink = h('a', {
      class: 'btn btn-primary download-btn',
      href: item.downloadUrl,
      download: item.name,
      onClick: () => {
        downloadedIds.add(item.id);
        downloadedChip.hidden = false;
        toast(t('common.downloadStarted', { name: truncateLabel(item.name, 30) }), 'info', 2200);
      }
    }, icon('download'), t('common.download'));

    const actions = [downloadLink];
    if (item.previewKind && item.previewUrl) {
      actions.push(
        h('button', {
          class: 'btn btn-ghost preview-btn',
          type: 'button',
          onClick: () => openPreview(item)
        }, icon('eye'), t('common.preview'))
      );
    }

    return h('article', {
      class: 'item-card received-item received-file-item',
      dataset: { itemId: item.id, kind: 'file' }
    },
      h('div', { class: 'received-file-top' },
        fileTile(item),
        h('div', { class: 'received-file-info' },
          h('div', { class: 'received-file-title-row' },
            h('h3', { class: 'received-file-name', dir: 'auto', title: item.name }, item.name),
            downloadedChip,
            fromChip
          ),
          h('div', { class: 'received-file-meta' },
            h('span', null, formatBytes(item.size)),
            h('span', { class: 'dot-sep' }, '·'),
            h('span', null, categoryLabel(item.category)),
            h('span', { class: 'dot-sep' }, '·'),
            time
          )
        )
      ),
      h('div', { class: 'received-file-actions' }, ...actions)
    );
  }

  // -------------------------------------------------------------------------
  // Preview modal (safe inline kinds only; URLs come from the server)
  // -------------------------------------------------------------------------
  function openPreview(item) {
    if (!item || !item.previewUrl) return;
    const titleId = `preview-title-${Date.now()}`;
    let mediaHost = null;
    const closePreview = () => previewModal && previewModal.close('dismiss');

    if (item.previewKind === 'image') {
      mediaHost = h('div', { class: 'preview-stage preview-stage-image' },
        h('img', { class: 'preview-media preview-image', src: item.previewUrl, alt: item.name, loading: 'eager' })
      );
    } else if (item.previewKind === 'video') {
      mediaHost = h('div', { class: 'preview-stage preview-stage-dark' },
        h('video', { class: 'preview-media preview-video', src: item.previewUrl, controls: true, playsinline: true, preload: 'metadata' })
      );
    } else if (item.previewKind === 'audio') {
      mediaHost = h('div', { class: 'preview-stage preview-stage-audio' },
        fileTile(item, { showThumb: false }),
        h('div', { class: 'preview-audio-info' },
          h('strong', { dir: 'auto' }, item.name),
          h('span', null, formatBytes(item.size))
        ),
        h('audio', { class: 'preview-audio', src: item.previewUrl, controls: true, preload: 'metadata' })
      );
    } else if (item.previewKind === 'pdf') {
      mediaHost = h('div', { class: 'preview-stage preview-stage-pdf' },
        h('iframe', { class: 'preview-frame', src: item.previewUrl, title: t('room.previewTitle', { name: item.name }) })
      );
    } else if (item.previewKind === 'text') {
      const pre = h('pre', { class: 'preview-text', dir: 'auto' }, t('room.textLoading'));
      mediaHost = h('div', { class: 'preview-stage preview-stage-text' }, pre);
      void fetch(item.previewUrl, { cache: 'no-store' })
        .then((response) => {
          if (!response.ok) throw new Error('PREVIEW_FAILED');
          return response.text();
        })
        .then((text) => {
          if (pre.isConnected) pre.textContent = text || t('room.textEmpty');
        })
        .catch(() => {
          if (pre.isConnected) pre.textContent = t('room.textLoadFailed');
        });
    } else {
      mediaHost = h('div', { class: 'preview-stage preview-stage-text' },
        h('p', { class: 'preview-fallback' }, t('room.previewUnavailable'))
      );
    }

    const downloadLink = h('a', {
      class: 'btn btn-primary',
      href: item.downloadUrl,
      download: item.name,
      onClick: () => {
        downloadedIds.add(item.id);
        toast(t('common.downloadStarted', { name: truncateLabel(item.name, 30) }), 'info', 2200);
      }
    }, icon('download'), t('room.downloadFile'));

    const actions = [downloadLink];
    if (['pdf', 'text', 'video', 'audio'].includes(item.previewKind)) {
      actions.push(
        h('a', {
          class: 'btn btn-ghost',
          href: item.previewUrl,
          target: '_blank',
          rel: 'noopener'
        }, icon('external'), t('room.openNewTab'))
      );
    }
    actions.push(
      h('button', { class: 'btn btn-ghost', type: 'button', onClick: closePreview }, t('common.close'))
    );

    const closeButton = h('button', {
      class: 'icon-btn',
      type: 'button',
      'aria-label': t('room.closePreviewAria'),
      onClick: closePreview
    }, icon('x'));

    const content = h('div', { class: 'preview-modal' },
      h('div', { class: 'modal-head preview-head' },
        h('div', { class: 'preview-head-text' },
          h('span', { class: 'eyebrow eyebrow-sm' }, icon('eye'), `${categoryLabel(item.category)} · ${formatBytes(item.size)}`),
          h('h2', { id: titleId, class: 'modal-title', dir: 'auto' }, item.name)
        ),
        closeButton
      ),
      mediaHost,
      h('div', { class: 'preview-actions' }, ...actions)
    );

    previewModal = openModal(content, {
      className: 'modal-preview',
      labelledBy: titleId,
      onClose: () => {
        for (const media of content.querySelectorAll('video, audio')) {
          try {
            media.pause();
            media.removeAttribute('src');
            media.load();
          } catch {
            // Ignore cleanup errors.
          }
        }
        previewModal = null;
      }
    });

    later(() => {
      if (!destroyed && closeButton.isConnected) closeButton.focus({ preventScroll: true });
    }, 70);
  }

  // -------------------------------------------------------------------------
  // Sending text
  // -------------------------------------------------------------------------
  function setTextButtonBusy(busy) {
    const button = refs.sendTextButton;
    if (!button) return;
    button.disabled = busy || !socketConnected;
    if (busy) setChildren(button, spinner(t('room.sending')));
    else setChildren(button, icon('send'), t('room.sendText'));
  }

  async function sendText() {
    if (sendingText || destroyed || !room) return;
    const input = refs.textInput;
    if (!input) return;
    const text = input.value.replace(/\r\n/g, '\n').trim();
    if (!text) {
      toast(t('room.emptyTextWarn'), 'warn', 2200);
      input.focus();
      return;
    }
    if (!socketConnected) {
      toast(t('room.socketDown'), 'error', 3200);
      return;
    }
    const limit = currentMaxText();
    if (text.length > limit) {
      toast(t('room.textTooLong', { max: faNum(limit) }), 'error', 3600);
      return;
    }

    sendingText = true;
    setTextButtonBusy(true);
    try {
      const data = await api(`/api/rooms/${encodeURIComponent(room.code)}/text`, {
        method: 'POST',
        token,
        body: { text }
      });
      if (destroyed) return;
      if (refs.textInput && refs.textInput.value.replace(/\r\n/g, '\n').trim() === text) {
        refs.textInput.value = '';
        refs.textInput.dispatchEvent(new Event('input'));
      }
      upsertItem(data.item, true);
      toast(t('room.textSent'), 'success', 1800);
      haptic(12);
      if (refs.textInput && !document.documentElement.classList.contains('tv-ui')) {
        refs.textInput.focus({ preventScroll: true });
      }
    } catch (error) {
      if (destroyed) return;
      if (isFatalApiError(error)) finish('expired', { lost: true });
      else toast(error.message || t('room.textSendFailed'), 'error', 4200);
    } finally {
      sendingText = false;
      if (!destroyed) setTextButtonBusy(false);
    }
  }

  // -------------------------------------------------------------------------
  // Sending files (one at a time, with progress and retry)
  // -------------------------------------------------------------------------
  function enqueueFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || destroyed || !room) return;
    const maxFileSize = limits?.maxFileSize || Infinity;
    let added = 0;

    for (const file of files) {
      if (file.size > maxFileSize) {
        toast(
          t('room.fileTooBig', { name: truncateLabel(file.name, 32), size: formatLimitLabel(maxFileSize) }),
          'error',
          4500
        );
        continue;
      }
      uploads.push({
        id: ++uploadSeq,
        file,
        status: 'queued',
        progress: 0,
        xhr: null,
        error: ''
      });
      added += 1;
    }

    if (added > 0) {
      renderQueue();
      processQueue();
    }
  }

  function processQueue() {
    if (destroyed || !room) return;
    if (uploads.some((entry) => entry.status === 'uploading')) return;
    const next = uploads.find((entry) => entry.status === 'queued');
    if (next) startUpload(next);
  }

  // Successful uploads are summarized into one toast per burst so sending a
  // batch of files does not stack one notification per file.
  function queueUploadToast(name) {
    uploadToastNames.push(name);
    if (uploadToastTimer) return;
    uploadToastTimer = setTimeout(() => {
      uploadToastTimer = null;
      if (destroyed) return;
      const names = uploadToastNames;
      uploadToastNames = [];
      if (!names.length) return;
      if (names.length === 1) {
        toast(t('room.uploadSingle', { name: truncateLabel(names[0], 44) }), 'success', 2400);
      } else {
        toast(
          t(names.length === 1 ? 'room.uploadBatchOne' : 'room.uploadBatchMany', { n: faNum(names.length) }),
          'success',
          2400
        );
      }
    }, 380);
  }

  function startUpload(entry) {
    entry.status = 'uploading';
    entry.progress = 0;
    entry.error = '';
    renderQueue();

    const xhr = new XMLHttpRequest();
    entry.xhr = xhr;
    xhr.open('POST', `/api/rooms/${encodeURIComponent(room.code)}/files`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept-Language', getLang());
    xhr.setRequestHeader('X-Lang', getLang());

    xhr.upload.onprogress = (event) => {
      if (entry.status !== 'uploading' || !event.lengthComputable) return;
      const percent = Math.min(99, Math.floor((event.loaded / event.total) * 100));
      if (percent !== entry.progress) {
        entry.progress = percent;
        updateQueueProgress(entry);
      }
    };

    xhr.onload = () => {
      entry.xhr = null;
      if (destroyed) return;
      let data = null;
      try {
        data = JSON.parse(xhr.responseText || 'null');
      } catch {
        data = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && data && Array.isArray(data.items)) {
        const index = uploads.indexOf(entry);
        if (index >= 0) uploads.splice(index, 1);
        renderQueue();
        for (const item of data.items) upsertItem(item, false);
        renderItems();
        queueUploadToast(entry.file.name);
        haptic(12);
        processQueue();
        return;
      }

      if (data && ['ROOM_NOT_FOUND', 'UNAUTHORIZED', 'ROOM_CLOSED'].includes(data.code)) {
        finish('expired', { lost: true });
        return;
      }

      entry.status = 'error';
      entry.error = (data && data.error) || (xhr.status === 0 ? t('room.uploadConnLost') : t('room.uploadFailed'));
      renderQueue();
      toast(entry.error, 'error', 4300);
      processQueue();
    };

    xhr.onerror = () => {
      entry.xhr = null;
      if (destroyed) return;
      entry.status = 'error';
      entry.error = t('room.uploadConnError');
      renderQueue();
      toast(entry.error, 'error', 4000);
      processQueue();
    };

    xhr.onabort = () => {
      entry.xhr = null;
      if (destroyed) return;
      const index = uploads.indexOf(entry);
      if (index >= 0) uploads.splice(index, 1);
      renderQueue();
      processQueue();
    };

    const form = new FormData();
    form.append('files', entry.file, entry.file.name);
    xhr.send(form);
  }

  function retryUpload(entry) {
    if (entry.status !== 'error') return;
    entry.status = 'queued';
    entry.progress = 0;
    entry.error = '';
    renderQueue();
    processQueue();
  }

  function cancelUpload(entry) {
    if (entry.status === 'uploading' && entry.xhr) {
      const xhr = entry.xhr;
      xhr.abort();
      return;
    }
    const index = uploads.indexOf(entry);
    if (index >= 0) uploads.splice(index, 1);
    renderQueue();
    processQueue();
  }

  function renderQueue() {
    const container = refs.queueList;
    if (!container) return;
    if (!uploads.length) {
      container.hidden = true;
      container.replaceChildren();
      return;
    }
    container.hidden = false;

    const nodes = uploads.map((entry) => {
      const isUploading = entry.status === 'uploading';
      const isError = entry.status === 'error';
      const percent = isUploading ? entry.progress : 0;
      const meta = isUploading
        ? t('room.queueMeta', { size: formatBytes(entry.file.size), percent: faNum(percent) })
        : isError
          ? entry.error
          : t('room.queueQueued', { size: formatBytes(entry.file.size) });

      const actions = [];
      if (isError) {
        actions.push(
          h('button', {
            class: 'btn btn-soft btn-sm',
            type: 'button',
            onClick: () => retryUpload(entry)
          }, icon('refresh'), t('common.retry'))
        );
        actions.push(
          h('button', {
            class: 'btn btn-ghost btn-sm',
            type: 'button',
            onClick: () => cancelUpload(entry)
          }, icon('x'), t('room.remove'))
        );
      } else {
        actions.push(
          h('button', {
            class: 'btn btn-ghost btn-sm',
            type: 'button',
            'aria-label': t('room.cancelAria', { name: entry.file.name }),
            onClick: () => cancelUpload(entry)
          }, icon('x'), t('room.cancel'))
        );
      }

      return h('div', {
        class: `queue-item queue-${entry.status}`,
        dataset: { uploadId: entry.id }
      },
        h('div', { class: 'queue-top' },
          h('div', { class: 'queue-file' },
            h('span', { class: 'queue-icon' }, isError ? icon('alert') : icon('file')),
            h('div', { class: 'queue-names' },
              h('strong', { dir: 'auto', title: entry.file.name }, entry.file.name),
              h('span', { class: 'queue-meta' }, meta)
            )
          ),
          h('div', { class: 'queue-actions' }, actions)
        ),
        isUploading
          ? h('div', { class: 'queue-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent) },
              h('i', { style: { width: `${percent}%` } })
            )
          : null,
        entry.status === 'queued'
          ? h('div', { class: 'queue-bar queue-bar-idle' }, h('i', { style: { width: '8%' } }))
          : null
      );
    });

    container.replaceChildren(
      h('div', { class: 'queue-head' }, icon('upload'), h('span', null, t('room.queueHead'))),
      ...nodes
    );
  }

  function updateQueueProgress(entry) {
    const container = refs.queueList;
    if (!container) return;
    const node = container.querySelector(`[data-upload-id="${entry.id}"]`);
    if (!node) return;
    const bar = node.querySelector('.queue-bar');
    if (bar) {
      bar.setAttribute('aria-valuenow', String(entry.progress));
      const fill = bar.querySelector('i');
      if (fill) fill.style.width = `${entry.progress}%`;
    }
    const meta = node.querySelector('.queue-meta');
    if (meta) {
      meta.textContent = t('room.queueMeta', {
        size: formatBytes(entry.file.size),
        percent: faNum(entry.progress)
      });
    }
  }

  function onDocumentPaste(event) {
    if (destroyed) return;
    const target = event.target;
    if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
    const files = event.clipboardData && event.clipboardData.files;
    if (files && files.length) {
      event.preventDefault();
      enqueueFiles(Array.from(files));
    }
  }

  // -------------------------------------------------------------------------
  // Closing the shared room (either participant can end the session)
  // -------------------------------------------------------------------------
  async function closeRoom() {
    if (closing || destroyed || !room) return;
    const confirmed = await confirmDialog({
      title: t('room.closeConfirmTitle'),
      message: t('room.closeConfirmMessage'),
      confirmText: t('room.closeConfirmOk'),
      cancelText: t('common.cancel'),
      danger: true
    });
    if (!confirmed || destroyed || !room) return;

    closing = true;
    abortUploads();
    try {
      await api(`/api/rooms/${encodeURIComponent(room.code)}`, { method: 'DELETE', token });
      if (destroyed) return;
      finish('closed', { byMe: true });
    } catch (error) {
      if (destroyed) return;
      if (error.status === 404) finish('closed', { byMe: true });
      else toast(error.message || t('room.closeFailed'), 'error', 4000);
    } finally {
      closing = false;
    }
  }

  buildView();
  document.title = t('room.title');
  document.addEventListener('paste', onDocumentPaste);
  document.addEventListener('visibilitychange', onVisibilityChange);
  connectSocket();

  return { destroy };
}
