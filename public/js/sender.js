// Host flow (/send): create a shared room, show its QR + 6-digit pairing code,
// and as soon as the other device joins, hand over to the shared room view
// where BOTH sides can send and receive.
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
  loadingBlock,
  formatLimitLabel,
  formatTtl,
  faNum,
  getSavedDeviceName,
  saveDeviceName,
  guessDevice,
  sessionJson,
  sessionSetJson,
  sessionRemove,
  playChime,
  haptic,
  homePath
} from './core.js';
import { mountRoom } from './room.js';
import { t } from './i18n.js';

const HOST_SESSION_KEY = 'dropfile:host-session';

function isFatalRoomError(error) {
  return Boolean(
    error &&
      (error.status === 404 ||
        error.status === 401 ||
        ['ROOM_NOT_FOUND', 'UNAUTHORIZED', 'ROOM_CLOSED'].includes(error.code))
  );
}

export function renderSender(root, ctx = {}) {
  let destroyed = false;
  let socket = null; // only while waiting for the other device
  let heartbeat = null;
  let info = null;
  let activeRoom = null; // handle returned by mountRoom()

  let viewer = 'loading'; // loading | setup | waiting | room | restore-error | ended
  let room = null;
  let pairingCode = null;
  let hostToken = null;
  let qrDataUrl = '';
  let joinUrl = '';
  let localOnly = false;
  let limits = null;
  let savedName = getSavedDeviceName();

  let socketConnected = false;
  let regenerating = false;
  let closing = false;

  let refs = {};

  // The Android host app forwards its hardware/gesture back button here.
  if (typeof ctx.setBackHandler === 'function') {
    ctx.setBackHandler(handleBackPress);
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------
  function clearSession() {
    sessionRemove(HOST_SESSION_KEY);
  }

  function saveSession(code, token) {
    sessionSetJson(HOST_SESSION_KEY, { roomCode: code, token });
  }

  function teardownWaitingSocket() {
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

  function destroyActiveRoom() {
    if (activeRoom) {
      const handle = activeRoom;
      activeRoom = null;
      handle.destroy();
    }
  }

  function cleanup() {
    destroyed = true;
    unbindLinkFit();
    destroyActiveRoom();
    teardownWaitingSocket();
  }

  async function loadInfo() {
    try {
      info = await api('/api/info');
    } catch {
      info = null;
    }
    afterInfo();
  }

  function afterInfo() {
    if (destroyed) return;
    if (viewer === 'setup') updateSetupNetworkNote();
  }

  // The room URL must always sit on one line: shrink its font just enough to
  // fit the full address, without truncation or overlap with the copy button.
  let linkResizeHandler = null;

  function unbindLinkFit() {
    if (linkResizeHandler) {
      window.removeEventListener('resize', linkResizeHandler);
      linkResizeHandler = null;
    }
  }

  function fitLinkText() {
    const el = refs.linkText;
    if (!el) return;
    const isTv = document.documentElement.classList.contains('tv-ui');
    const maxSize = isTv ? 20 : window.matchMedia && window.matchMedia('(max-width: 600px)').matches ? 17 : 15.2;
    const minSize = 9;
    let size = maxSize;
    el.style.fontSize = size + 'px';
    let guard = 0;
    while (el.scrollWidth > el.clientWidth + 0.5 && size > minSize && guard < 40) {
      size = Math.max(minSize, size - 0.5);
      el.style.fontSize = size.toFixed(1) + 'px';
      guard += 1;
    }
  }

  function bindLinkFit() {
    unbindLinkFit();
    linkResizeHandler = () => fitLinkText();
    window.addEventListener('resize', linkResizeHandler);
    fitLinkText();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!destroyed && viewer === 'waiting') fitLinkText();
      }).catch(() => {});
    }
  }

  function applyHostState(state) {
    room = state.room;
    if (state.limits) limits = state.limits;
    if (state.pairingCode) pairingCode = state.pairingCode;
    if (state.joinUrl) joinUrl = state.joinUrl;
    if (state.qrDataUrl) qrDataUrl = state.qrDataUrl;
    localOnly = Boolean(state.localOnly);
  }

  // -------------------------------------------------------------------------
  // Setup view
  // -------------------------------------------------------------------------
  function renderSetup(notice = '', noticeType = 'info') {
    unbindLinkFit();
    teardownWaitingSocket();
    destroyActiveRoom();
    viewer = 'setup';
    room = null;
    pairingCode = null;
    refs = {};

    const nameInput = h('input', {
      id: 'hostName',
      class: 'input input-lg',
      type: 'text',
      maxlength: '40',
      value: savedName,
      placeholder: t('sender.namePlaceholder'),
      autocomplete: 'off',
      enterkeyhint: 'go',
      'aria-describedby': 'hostNameHint'
    });

    const submitButton = h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' },
      icon('qr'),
      h('span', null, t('sender.createBtn'))
    );

    const networkNote = h('div', { class: 'setup-network-note' });
    refs.setupNetworkNote = networkNote;

    const form = h('form', { class: 'setup-form', novalidate: true },
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'hostName' }, t('sender.nameLabel')),
        nameInput,
        h('p', { class: 'hint', id: 'hostNameHint' }, t('sender.nameHint'))
      ),
      submitButton
    );

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitButton.disabled) return;
      const name = saveDeviceName(nameInput.value) || guessDevice().label;
      submitButton.disabled = true;
      setChildren(submitButton, spinner(t('sender.creating')));

      try {
        const data = await api('/api/rooms', {
          method: 'POST',
          body: { name, type: guessDevice().label }
        });
        if (destroyed) return;
        hostToken = data.hostToken;
        saveSession(data.room.code, hostToken);
        applyHostState(data);
        renderWaiting();
        connectWaitingSocket();
      } catch (error) {
        if (destroyed) return;
        toast(error.message || t('sender.createFailed'), 'error', 4500);
        submitButton.disabled = false;
        setChildren(submitButton, icon('qr'), h('span', null, t('sender.createBtn')));
      }
    });

    const page = h('div', { class: 'sender-page setup-page' },
      h('section', { class: 'center-stage' },
        h('div', { class: 'card setup-card' },
          h('div', { class: 'setup-icon-wrap' },
            h('div', { class: 'setup-icon' }, icon('qr')),
            h('span', { class: 'setup-orbit setup-orbit-a' }),
            h('span', { class: 'setup-orbit setup-orbit-b' })
          ),
          h('h1', { class: 'setup-title' }, t('sender.setupTitle')),
          h('p', { class: 'setup-lead' }, t('sender.setupLead')),
          notice ? h('div', { class: `inline-note ${noticeType}` }, icon(noticeType === 'warn' ? 'alert' : 'info'), h('span', null, notice)) : null,
          form,
          networkNote,
          h('div', { class: 'setup-steps' },
            h('div', { class: 'setup-step' }, h('span', null, faNum(1)), h('p', null, t('sender.setupStep1'))),
            h('div', { class: 'setup-step' }, h('span', null, faNum(2)), h('p', null, t('sender.setupStep2'))),
            h('div', { class: 'setup-step' }, h('span', null, faNum(3)), h('p', null, t('sender.setupStep3')))
          )
        )
      )
    );

    root.replaceChildren(page);
    refs.setupNameInput = nameInput;
    updateSetupNetworkNote();
    setTimeout(() => {
      if (destroyed || viewer !== 'setup') return;
      // On Android TV never auto-focus the text field (it would pop up the
      // on-screen keyboard); focus the main action button instead.
      if (document.documentElement.classList.contains('tv-ui')) submitButton.focus({ preventScroll: true });
      else nameInput.focus({ preventScroll: true });
    }, 80);
  }

  function updateSetupNetworkNote() {
    const slot = refs.setupNetworkNote;
    if (!slot) return;
    if (!info) {
      slot.replaceChildren();
      return;
    }
    const hasLan = (info.addresses || []).length > 0;
    const publicOutside = info.publicUrlConfigured;
    if (hasLan || publicOutside) {
      slot.replaceChildren(
        h('div', { class: 'inline-note ok' },
          icon('wifi'),
          h('span', null, hasLan ? t('sender.lanReady') : t('sender.publicUrlUsed'))
        )
      );
    } else {
      slot.replaceChildren(
        h('div', { class: 'inline-note warn' },
          icon('alert'),
          h('span', null, t('sender.noLan'))
        )
      );
    }
  }

  // -------------------------------------------------------------------------
  // Waiting-room socket: the only job is to notice when the other device joins
  // -------------------------------------------------------------------------
  function connectWaitingSocket() {
    teardownWaitingSocket();
    const current = createRoomSocket({ roomCode: room.code, token: hostToken });
    socket = current;

    current.on('connect', () => {
      if (destroyed || socket !== current) return;
      socketConnected = true;
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = setInterval(() => {
        if (socket && socket.connected) socket.emit('room:touch');
      }, 45_000);
    });

    current.on('disconnect', () => {
      if (destroyed || socket !== current) return;
      socketConnected = false;
    });

    current.on('connect_error', (error) => {
      if (destroyed || socket !== current) return;
      socketConnected = false;
      const message = error && error.message;
      if (['ROOM_NOT_FOUND', 'UNAUTHORIZED', 'ROOM_CLOSED'].includes(message)) {
        handleEnded('expired', false, { sessionLost: true });
      }
    });

    current.on('room:snapshot', (snapshot) => {
      if (destroyed || socket !== current || !snapshot || !snapshot.room) return;
      if (snapshot.room.status === 'paired') {
        applyHostState(snapshot);
        enterRoom(snapshot, { justPaired: true });
        return;
      }
      const nextCode = snapshot.pairingCode || pairingCode;
      if (nextCode && nextCode !== pairingCode) {
        pairingCode = nextCode;
        if (viewer === 'waiting') updateWaitingCode();
      }
    });

    current.on('room:paired', (payload) => {
      if (destroyed || socket !== current) return;
      const baseRoom = payload && payload.room ? payload.room : room;
      const peer = payload && payload.peer ? payload.peer : null;
      const nextRoom = { ...(room || {}), ...(baseRoom || {}) };
      if (peer) nextRoom.guest = { ...(nextRoom.guest || {}), ...peer, online: Boolean(peer.online) };
      pairingCode = null;
      enterRoom({ room: nextRoom, items: [], limits }, { justPaired: true });
    });

    current.on('room:closed', (payload) => {
      if (destroyed || socket !== current) return;
      handleEnded(payload && payload.reason === 'expired' ? 'expired' : 'closed', false);
    });

    current.connect();
  }

  // -------------------------------------------------------------------------
  // Shared room (handled by room.js for both host and guest)
  // -------------------------------------------------------------------------
  function enterRoom(state, { justPaired = false } = {}) {
    if (destroyed) return;
    destroyActiveRoom();
    teardownWaitingSocket();
    viewer = 'room';
    refs = {};
    room = state.room;
    if (state.limits) limits = state.limits;

    activeRoom = mountRoom({
      root,
      token: hostToken,
      role: 'host',
      room: state.room,
      items: state.items || [],
      limits,
      onClosed: ({ reason, byMe, lost }) => {
        // A detached room (closed through the back-button flow) must not draw the ended view.
        if (activeRoom === null) return;
        activeRoom = null;
        handleEnded(reason, byMe, { sessionLost: lost });
      }
    });

    if (justPaired) {
      playChime();
      haptic(28);
      toast(t('sender.pairedToast'), 'success', 3600);
    }
  }

  // -------------------------------------------------------------------------
  // Boot: resume a stored host session, otherwise show the setup form
  // -------------------------------------------------------------------------
  async function restoreRoom(roomCode, token) {
    viewer = 'loading';
    refs = {};
    root.replaceChildren(loadingBlock(t('sender.restoring')));
    try {
      const state = await api(`/api/rooms/${encodeURIComponent(roomCode)}`, { token });
      if (destroyed) return;
      hostToken = token;
      applyHostState(state);
      if (state.room.status === 'paired') {
        enterRoom(state);
      } else {
        renderWaiting();
        connectWaitingSocket();
      }
    } catch (error) {
      if (destroyed) return;
      if (isFatalRoomError(error)) {
        clearSession();
        renderSetup(t('sender.oldRoomClosed'), 'info');
      } else {
        renderRestoreError(roomCode, token);
      }
    }
  }

  function renderRestoreError(roomCode, token) {
    viewer = 'restore-error';
    refs = {};
    const retryButton = h('button', {
      class: 'btn btn-primary btn-lg',
      type: 'button',
      onClick: () => void restoreRoom(roomCode, token)
    }, icon('refresh'), t('common.retry'));
    const freshButton = h('button', {
      class: 'btn btn-ghost btn-lg',
      type: 'button',
      onClick: () => {
        clearSession();
        renderSetup();
      }
    }, t('sender.newRoom'));

    root.replaceChildren(
      h('section', { class: 'center-stage' },
        h('div', { class: 'card message-card' },
          h('div', { class: 'message-icon message-icon-warn' }, icon('wifi')),
          h('h1', { class: 'message-title' }, t('sender.restoreTitle')),
          h('p', { class: 'message-text' }, t('sender.restoreText')),
          h('div', { class: 'message-actions' }, retryButton, freshButton)
        )
      )
    );
  }

  // -------------------------------------------------------------------------
  // Waiting view (QR + pairing code)
  // -------------------------------------------------------------------------
  function renderWaiting() {
    viewer = 'waiting';
    refs = {};

    const codeDigits = String(pairingCode || '------').split('');
    const codeRow = h('div', {
      class: 'pair-code',
      dir: 'ltr',
      role: 'img',
      'aria-label': t('sender.codeAria', { code: codeDigits.join(' ') })
    }, codeDigits.map((digit, index) => h('span', { class: 'pair-digit', style: { '--i': index } }, digit)));

    const copyButton = h('button', {
      class: 'btn btn-soft btn-sm copy-link-btn',
      type: 'button',
      onClick: () => copyWithToast(joinUrl, t('sender.linkCopied'))
    }, icon('copy'), t('sender.copyLink'));

    // Shown only in the TV layout (CSS hides it on phones/desktop) so the
    // 6-digit security code can also be copied with just the remote's OK key.
    const copyCodeButton = h('button', {
      class: 'btn btn-soft btn-sm copy-code-btn',
      type: 'button',
      onClick: () => copyWithToast(pairingCode ? String(pairingCode) : '', t('sender.codeCopied'))
    }, icon('copy'), t('sender.copyCode'));

    const regenButton = h('button', {
      class: 'btn btn-ghost regen-code-btn',
      type: 'button',
      onClick: () => void regenerateCode()
    }, icon('refresh'), t('sender.newCode'));

    const closeButton = h('button', {
      class: 'btn btn-ghost btn-danger-text',
      type: 'button',
      onClick: () => void closeRoom()
    }, icon('power'), t('sender.closeRoom'));

    const linkText = h('code', { class: 'link-text', dir: 'ltr', title: joinUrl || '' }, joinUrl || '—');
    const codeHost = h('div', { class: 'code-host' }, codeRow);

    const page = h('div', { class: 'sender-page waiting-page' },
      h('div', { class: 'waiting-grid' },
        h('section', { class: 'card qr-card' },
          h('div', { class: 'step-head' },
            h('span', { class: 'step-pill' }, faNum(1)),
            h('div', null,
              h('h2', null, t('sender.qrTitle')),
              h('p', null, t('sender.qrDesc'))
            )
          ),
          // On phones/desktop the room code sits right under the QR; the TV layout
          // places it beside the QR so the whole waiting page fits one screen.
          h('div', { class: 'qr-main' },
            h('div', { class: 'qr-shell' },
              qrDataUrl
                ? h('img', { class: 'qr-image', src: qrDataUrl, alt: t('sender.qrAlt'), width: '720', height: '720' })
                : h('div', { class: 'qr-placeholder' }, icon('qr')),
              h('div', { class: 'qr-status-pill' },
                h('span', { class: 'pulse-dot' }),
                t('sender.waitingPill')
              )
            ),
            h('div', { class: 'qr-room-code' },
              h('span', { class: 'qr-room-code-label' }, t('sender.roomCodeLabel')),
              h('code', { class: 'qr-room-code-value', dir: 'ltr' }, room?.displayCode || '—')
            )
          ),
          h('div', { class: 'link-box' },
            linkText,
            copyButton
          ),
          localOnly
            ? h('div', { class: 'inline-note warn' },
                icon('alert'),
                h('span', null, t('sender.localOnlyWarn'))
              )
            : null,
          h('p', { class: 'qr-footnote' }, icon('shield'), t('sender.securityCodeAfterJoin'))
        ),
        h('section', { class: 'card code-card' },
          h('div', { class: 'step-head' },
            h('span', { class: 'step-pill' }, faNum(2)),
            h('div', null,
              h('h2', null, t('sender.codeTitle'))
            )
          ),
          codeHost,
          h('div', { class: 'code-actions' }, copyCodeButton, regenButton, closeButton),
          h('div', { class: 'session-facts' },
            h('div', { class: 'fact-row' },
              h('span', null, t('sender.ttlLabel')),
              h('span', null, room ? t('sender.ttlValue', { ttl: formatTtl(room.ttlMinutes) }) : '—')
            )
          )
        )
      )
    );

    root.replaceChildren(page);
    refs = {
      codeHost,
      regenButton,
      closeButton,
      copyButton,
      linkText
    };
    bindLinkFit();
  }

  function updateWaitingCode() {
    if (viewer !== 'waiting' || !refs.codeHost) return;
    const digits = String(pairingCode || '------').split('');
    refs.codeHost.replaceChildren(
      h('div', {
        class: 'pair-code',
        dir: 'ltr',
        role: 'img',
        'aria-label': t('sender.codeAria', { code: digits.join(' ') })
      }, digits.map((digit, index) => h('span', { class: 'pair-digit', style: { '--i': index } }, digit)))
    );
  }

  async function copyWithToast(text, successMessage) {
    if (!text) return;
    const ok = await copyText(text);
    if (ok) toast(successMessage, 'success', 2000);
    else toast(t('common.copyFailed'), 'error', 3600);
  }

  async function regenerateCode() {
    if (regenerating || !room || room.status === 'paired') return;
    regenerating = true;
    if (refs.regenButton) {
      refs.regenButton.disabled = true;
      setChildren(refs.regenButton, spinner(t('sender.codeCreating')));
    }
    try {
      const data = await api(`/api/rooms/${encodeURIComponent(room.code)}/regenerate-code`, {
        method: 'POST',
        token: hostToken
      });
      if (destroyed) return;
      pairingCode = data.pairingCode;
      if (viewer === 'waiting') {
        updateWaitingCode();
        if (refs.codeHost) {
          refs.codeHost.classList.remove('code-flash');
          void refs.codeHost.offsetWidth;
          refs.codeHost.classList.add('code-flash');
        }
      }
      toast(t('sender.codeRegenerated'), 'success', 3000);
    } catch (error) {
      if (destroyed) return;
      if (isFatalRoomError(error)) handleEnded('expired', false, { sessionLost: true });
      else toast(error.message || t('sender.codeFailed'), 'error', 4000);
    } finally {
      regenerating = false;
      if (!destroyed && viewer === 'waiting' && refs.regenButton) {
        refs.regenButton.disabled = false;
        setChildren(refs.regenButton, icon('refresh'), t('sender.newCode'));
      }
    }
  }

  // -------------------------------------------------------------------------
  // Closing the waiting room / ended view
  // -------------------------------------------------------------------------
  async function closeRoom() {
    if (closing || !room) return;
    const paired = room.status === 'paired';
    const confirmed = await confirmDialog({
      title: t('sender.confirmCloseTitle'),
      message: paired ? t('room.closeConfirmMessage') : t('sender.confirmCloseWaiting'),
      confirmText: paired ? t('sender.confirmEndFiles') : t('sender.closeRoom'),
      cancelText: t('common.cancel'),
      danger: true
    });
    if (!confirmed || destroyed || !room) return;

    closing = true;
    try {
      await api(`/api/rooms/${encodeURIComponent(room.code)}`, { method: 'DELETE', token: hostToken });
      if (destroyed) return;
      handleEnded('closed', true);
    } catch (error) {
      if (destroyed) return;
      if (error.status === 404) handleEnded('closed', true);
      else toast(error.message || t('sender.closeFailed'), 'error', 4000);
    } finally {
      closing = false;
    }
  }

  function handleEnded(reason, byMe, { sessionLost = false } = {}) {
    if (destroyed || viewer === 'ended') return;
    const displayCode = room?.displayCode || '';
    destroyActiveRoom();
    teardownWaitingSocket();
    clearSession();
    room = null;
    pairingCode = null;
    viewer = 'ended';
    refs = {};
    document.title = t('common.endedTitle');
    renderEnded(reason, byMe, displayCode, sessionLost);
  }

  function renderEnded(reason, byMe, displayCode, sessionLost) {
    let title = t('sender.endedTitle');
    let message = t('sender.endedByMeText');
    if (reason === 'expired' || sessionLost) {
      title = t('sender.endedExpiredTitle');
      message = t('sender.endedExpiredText');
    } else if (!byMe) {
      title = t('sender.endedTitle');
      message = t('sender.endedByPeerText');
    }

    const newButton = h('button', {
      class: 'btn btn-primary btn-lg',
      type: 'button',
      onClick: () => {
        viewer = 'setup';
        renderSetup();
      }
    }, icon('qr'), t('sender.newRoom'));

    // Inside the host app, "Back to home" returns to the app's first screen (/send).
    const homeLink = h('a', { class: 'btn btn-ghost btn-lg', href: homePath(), dataset: { link: '' } }, t('common.backHome'));

    root.replaceChildren(
      h('section', { class: 'center-stage' },
        h('div', { class: 'card message-card' },
          h('div', { class: 'message-icon message-icon-ok' }, icon('check')),
          h('h1', { class: 'message-title' }, title),
          h('p', { class: 'message-text' }, message),
          displayCode ? h('p', { class: 'ended-code' }, t('sender.endedCode'), h('code', { dir: 'ltr' }, displayCode)) : null,
          h('div', { class: 'message-actions' }, newButton, homeLink)
        )
      )
    );
  }

  // -------------------------------------------------------------------------
  // Start
  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // Hardware/system back button (Android host app): confirm before closing a
  // room, then land on the main setup screen. From the main screen the app
  // itself is closed by the native side.
  // -------------------------------------------------------------------------
  function handleBackPress() {
    if (closing) return 'handled';
    if (viewer === 'waiting' && room) {
      void closeWaitingToMain();
      return 'handled';
    }
    if (viewer === 'room' && activeRoom && room) {
      void closePairedToMain();
      return 'handled';
    }
    return 'exit';
  }

  function resetToMainSetup() {
    clearSession();
    hostToken = null;
    renderSetup();
  }

  async function closeWaitingToMain() {
    if (closing || !room) return;
    const confirmed = await confirmDialog({
      title: t('sender.confirmCloseTitle'),
      message: t('sender.confirmCloseWaiting'),
      confirmText: t('sender.closeRoom'),
      cancelText: t('common.cancel'),
      danger: true
    });
    if (!confirmed || destroyed || viewer !== 'waiting' || !room) return;
    const code = room.code;
    const token = hostToken;
    closing = true;
    try {
      await api(`/api/rooms/${encodeURIComponent(code)}`, { method: 'DELETE', token });
    } catch (error) {
      if (!(error && error.status === 404)) {
        closing = false;
        if (!destroyed) toast((error && error.message) || t('sender.closeFailed'), 'error', 4000);
        return;
      }
    }
    closing = false;
    if (destroyed) return;
    resetToMainSetup();
  }

  async function closePairedToMain() {
    if (closing || !room) return;
    const confirmed = await confirmDialog({
      title: t('room.closeConfirmTitle'),
      message: t('room.closeConfirmMessage'),
      confirmText: t('room.closeConfirmOk'),
      cancelText: t('common.cancel'),
      danger: true
    });
    if (!confirmed || destroyed || viewer !== 'room' || !room) return;
    const code = room.code;
    const token = hostToken;
    closing = true;
    try {
      await api(`/api/rooms/${encodeURIComponent(code)}`, { method: 'DELETE', token });
    } catch (error) {
      if (!(error && error.status === 404)) {
        closing = false;
        if (!destroyed) toast((error && error.message) || t('room.closeFailed'), 'error', 4000);
        return;
      }
    }
    closing = false;
    if (destroyed) return;
    // Leave the shared room UI without drawing the "room ended" screen.
    destroyActiveRoom();
    resetToMainSetup();
  }

  void loadInfo();

  const saved = sessionJson(HOST_SESSION_KEY);
  if (saved && saved.roomCode && saved.token) {
    hostToken = saved.token;
    void restoreRoom(saved.roomCode, saved.token);
  } else {
    renderSetup();
  }

  return cleanup;
}
