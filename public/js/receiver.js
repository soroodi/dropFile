// Guest flow (/receive → /r/:code): scan the room QR or type its code, then
// enter the 6-digit pairing code shown on the room creator's screen. Once
// paired, both devices share the same two-way room view (room.js).
import {
  h,
  icon,
  api,
  toast,
  setChildren,
  spinner,
  loadingBlock,
  errorState,
  formatCountdown,
  faNum,
  getSavedDeviceName,
  saveDeviceName,
  guessDevice,
  storageGet,
  storageSet,
  storageRemove,
  deviceIconForType,
  playChime,
  haptic,
  toLatinDigitsClient
} from './core.js';
import {
  decodeQrFromImageFile,
  isValidRoomCodeClient,
  liveScanSupported,
  normalizeRoomCodeClient,
  openQrScanner,
  roomCodeFromQrText
} from './scanner.js';
import { mountRoom } from './room.js';
import { t } from './i18n.js';

const tokenKey = (roomCode) => `dropfile:guest:${roomCode}:token`;

function extractCodeFromDecodeResult(result) {
  if (!result) return null;
  if (typeof result === 'string') return result;
  if (result.raw) return roomCodeFromQrText(result.raw);
  return null;
}

// ===========================================================================
// Join landing page (/receive)
// ===========================================================================
export function renderReceiverLanding(root, ctx) {
  let destroyed = false;
  let activeScanner = null;
  let photoBusy = false;

  const scanCanLive = liveScanSupported();
  const scanError = h('p', { class: 'form-error', role: 'alert', 'aria-live': 'polite' });

  const captureInput = h('input', {
    type: 'file',
    accept: 'image/*',
    capture: 'environment',
    class: 'sr-only',
    'aria-label': t('receive.captureAria')
  });

  const captureLabel = h('label', {
    class: `btn btn-lg capture-btn ${scanCanLive ? 'btn-soft' : 'btn-primary'}`
  });

  function paintCaptureButton() {
    if (photoBusy) {
      setChildren(captureLabel, spinner(t('receive.readingQr')), captureInput);
      captureInput.disabled = true;
    } else {
      setChildren(
        captureLabel,
        icon('camera'),
        h('span', null, scanCanLive ? t('receive.captureShort') : t('receive.captureWithCamera')),
        captureInput
      );
      captureInput.disabled = false;
    }
  }
  paintCaptureButton();

  function showScanError(message) {
    scanError.textContent = message;
    scanError.classList.add('show');
  }

  function clearScanError() {
    scanError.textContent = '';
    scanError.classList.remove('show');
  }

  captureInput.addEventListener('change', async () => {
    const file = captureInput.files && captureInput.files[0];
    captureInput.value = '';
    if (!file || photoBusy || destroyed) return;
    photoBusy = true;
    clearScanError();
    paintCaptureButton();
    try {
      const result = await decodeQrFromImageFile(file);
      if (destroyed) return;
      const code = extractCodeFromDecodeResult(result);
      if (code) {
        toast(t('receive.qrReadToast'), 'success', 1800);
        ctx.navigate(`/r/${code}`);
      } else {
        showScanError(result ? t('receive.notDropFileQr') : t('receive.noQrInImage'));
      }
    } catch {
      if (!destroyed) showScanError(t('receive.imageReadFailed'));
    } finally {
      photoBusy = false;
      if (!destroyed) paintCaptureButton();
    }
  });

  function openScanner() {
    if (activeScanner || destroyed) return;
    clearScanError();
    activeScanner = openQrScanner({
      onDetected: (code) => {
        activeScanner = null;
        if (!destroyed) ctx.navigate(`/r/${code}`);
      },
      onDismiss: () => {
        activeScanner = null;
      }
    });
  }

  const liveButton = h('button', {
    class: 'btn btn-primary btn-lg scan-live-btn',
    type: 'button',
    onClick: openScanner
  }, icon('scan'), t('receive.openCameraScan'));

  const scanCard = h('section', { class: 'card scan-card' },
    h('div', { class: 'feature-illustration feature-illustration-scan' },
      h('div', { class: 'scan-visual' },
        icon('qr'),
        h('span', { class: 'scan-visual-line' })
      )
    ),
    h('h2', null, t('receive.scanTitle')),
    h('p', { class: 'card-lead' }, scanCanLive ? t('receive.scanLeadLive') : t('receive.scanLeadNative')),
    h('div', { class: 'scan-actions' },
      scanCanLive ? liveButton : null,
      captureLabel
    ),
    scanError,
    !scanCanLive
      ? h('div', { class: 'inline-note info' },
          icon('info'),
          h('span', null, t('receive.insecureNote'))
        )
      : null,
    h('p', { class: 'scan-native-hint' }, icon('phone'), t('receive.nativeHint'))
  );

  const roomInput = h('input', {
    class: 'input input-code input-lg',
    id: 'roomCodeInput',
    type: 'text',
    dir: 'ltr',
    inputmode: 'text',
    autocapitalize: 'characters',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'XXXX-XXXX',
    maxlength: '9',
    'aria-describedby': 'roomCodeHint roomCodeError'
  });
  const roomError = h('p', { class: 'form-error', id: 'roomCodeError', role: 'alert', 'aria-live': 'polite' });
  const roomForm = h('form', { class: 'room-code-form', novalidate: true },
    h('label', { class: 'field-label', for: 'roomCodeInput' }, t('receive.roomCodeLabel')),
    roomInput,
    h('p', { class: 'hint', id: 'roomCodeHint' }, t('receive.roomCodeHint')),
    roomError,
    h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' }, t('receive.continue'), icon('arrowLeft'))
  );

  roomInput.addEventListener('input', () => {
    const raw = normalizeRoomCodeClient(roomInput.value).slice(0, 8);
    roomInput.value = raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
    roomError.textContent = '';
    roomError.classList.remove('show');
  });

  roomForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const code = normalizeRoomCodeClient(roomInput.value);
    if (code.length !== 8 || !isValidRoomCodeClient(code)) {
      roomError.textContent = code.length ? t('receive.roomCodeLength') : t('receive.roomCodeEmpty');
      roomError.classList.add('show');
      roomInput.focus();
      return;
    }
    ctx.navigate(`/r/${code}`);
  });

  const roomCard = h('section', { class: 'card room-code-card' },
    h('div', { class: 'feature-illustration feature-illustration-keyboard' },
      h('div', { class: 'keyboard-visual' },
        ...['K', '7', 'M', '2', '·', 'P', '9', 'Q', 'X'].map((key, index) =>
          h('span', { class: index === 4 ? 'is-dot' : '' }, key)
        )
      )
    ),
    h('h2', null, t('receive.orEnterCode')),
    h('p', { class: 'card-lead' }, t('receive.roomCodeLead')),
    roomForm
  );

  const tips = h('section', { class: 'card tips-card' },
    h('div', { class: 'tips-head' },
      h('span', { class: 'feature-icon tone-teal' }, icon('wifi')),
      h('div', null,
        h('h2', null, t('receive.tipsTitle')),
        h('p', null, t('receive.tipsLead'))
      )
    ),
    h('ul', { class: 'tips-list' },
      h('li', null, icon('wifi'), h('span', null, t('receive.tip1'))),
      h('li', null, icon('shield'), h('span', null, t('receive.tip2'))),
      h('li', null, icon('refresh'), h('span', null, t('receive.tip3')))
    )
  );

  const page = h('div', { class: 'receive-page' },
    h('div', { class: 'page-head' },
      h('a', { class: 'back-link', href: '/', dataset: { link: '' } }, icon('arrowRight'), t('common.backHome')),
      h('span', { class: 'eyebrow eyebrow-sm' }, icon('scan'), t('receive.eyebrow'))
    ),
    h('div', { class: 'page-title-block' },
      h('h1', null, t('receive.pageTitle')),
      h('p', null, t('receive.pageLead'))
    ),
    h('div', { class: 'receive-grid' }, scanCard, roomCard),
    tips
  );

  root.replaceChildren(page);

  return function cleanup() {
    destroyed = true;
    if (activeScanner) {
      const scanner = activeScanner;
      activeScanner = null;
      scanner.close('route');
    }
  };
}

// ===========================================================================
// Guest room page (/r/:code)
// ===========================================================================
export function renderReceiverJoin(root, ctx, rawCode) {
  const code = normalizeRoomCodeClient(rawCode);
  let destroyed = false;
  let viewer = 'loading';
  let room = null;
  let guestToken = '';
  let activeRoom = null;
  let refs = {};

  function destroyActiveRoom() {
    if (activeRoom) {
      const handle = activeRoom;
      activeRoom = null;
      handle.destroy();
    }
  }

  function cleanup() {
    destroyed = true;
    destroyActiveRoom();
  }

  // -------------------------------------------------------------------------
  // Boot: resume a stored guest token, otherwise show join info / pair form
  // -------------------------------------------------------------------------
  async function boot() {
    if (destroyed) return;
    if (!isValidRoomCodeClient(code)) {
      viewer = 'missing';
      root.replaceChildren(
        errorState({
          iconName: 'qr',
          title: t('join.invalidCodeTitle'),
          message: t('join.invalidCodeText'),
          actionLabel: t('join.backToJoin'),
          href: '/receive'
        })
      );
      return;
    }

    viewer = 'loading';
    root.replaceChildren(loadingBlock(t('join.checking')));

    const stored = storageGet(tokenKey(code), '');
    if (stored) {
      try {
        const state = await api(`/api/rooms/${code}`, { token: stored });
        if (destroyed) return;
        guestToken = stored;
        enterRoom(state, { justPaired: false });
        return;
      } catch (error) {
        if (destroyed) return;
        if (error.status === 401 || error.status === 404) {
          storageRemove(tokenKey(code));
        } else {
          renderBootNetworkError();
          return;
        }
      }
    }

    await loadJoinInfo();
  }

  function renderBootNetworkError() {
    viewer = 'error';
    root.replaceChildren(
      errorState({
        iconName: 'wifi',
        title: t('common.connectionErrorTitle'),
        message: t('join.bootNetText'),
        actionLabel: t('common.retry'),
        onAction: () => void boot()
      })
    );
  }

  async function loadJoinInfo() {
    try {
      const info = await api(`/api/rooms/${code}/public`);
      if (destroyed) return;
      if (info.status === 'paired') renderAlreadyPaired(info);
      else renderPairForm(info);
    } catch (error) {
      if (destroyed) return;
      if (error.status === 404) renderMissingRoom(error.message);
      else renderBootNetworkError();
    }
  }

  function renderMissingRoom(message) {
    viewer = 'missing';
    refs = {};
    root.replaceChildren(
      errorState({
        iconName: 'clock',
        title: t('join.missingTitle'),
        message: message || t('join.missingText'),
        actionLabel: t('common.joinAnother'),
        href: '/receive'
      })
    );
  }

  function renderAlreadyPaired(info) {
    viewer = 'already-paired';
    refs = {};
    root.replaceChildren(
      errorState({
        iconName: 'lock',
        title: t('join.alreadyPairedTitle'),
        message: t('join.alreadyPairedText', { name: info?.host?.name || t('device.hostFallback') }),
        actionLabel: t('common.joinAnother'),
        href: '/receive'
      })
    );
  }

  // -------------------------------------------------------------------------
  // Pairing form
  // -------------------------------------------------------------------------
  function renderPairForm(info) {
    viewer = 'pairing';
    refs = {};
    let submitting = false;
    let lockedUntil = 0;
    let lockTimerId = null;
    let autoTimerId = null;
    const timers = new Set();

    function later(fn, ms) {
      const id = setTimeout(() => {
        timers.delete(id);
        if (!destroyed) fn();
      }, ms);
      timers.add(id);
      return id;
    }

    function clearTimer(id) {
      if (id === null || id === undefined) return;
      clearTimeout(id);
      clearInterval(id);
      timers.delete(id);
    }

    const hostIcon = deviceIconForType(info.host?.type);

    const nameInput = h('input', {
      id: 'guestName',
      class: 'input input-lg',
      type: 'text',
      maxlength: '40',
      value: getSavedDeviceName(),
      autocomplete: 'name',
      enterkeyhint: 'next',
      placeholder: t('join.namePlaceholder')
    });

    const otpInputs = Array.from({ length: 6 }, (_, index) =>
      h('input', {
        class: 'otp-input',
        type: 'text',
        inputmode: 'numeric',
        pattern: '[0-9]*',
        maxlength: '1',
        dir: 'ltr',
        autocomplete: index === 0 ? 'one-time-code' : 'off',
        'aria-label': t('join.otpDigitAria', { n: faNum(index + 1) }),
        enterkeyhint: index === 5 ? 'done' : 'next'
      })
    );
    const otpBox = h('div', { class: 'otp', dir: 'ltr', role: 'group', 'aria-label': t('join.otpGroupAria') }, ...otpInputs);

    const errorEl = h('p', { class: 'form-error', id: 'pairError', role: 'alert', 'aria-live': 'assertive' });
    const submitButton = h('button', { class: 'btn btn-primary btn-lg btn-block pair-submit', type: 'submit' },
      icon('shield'), t('join.submit')
    );

    function getCode() {
      return otpInputs.map((input) => toLatinDigitsClient(input.value).replace(/\D/g, '')).join('');
    }

    function setFormDisabled(disabled) {
      nameInput.disabled = disabled;
      for (const input of otpInputs) input.disabled = disabled;
      submitButton.disabled = disabled;
    }

    function setSubmitting(busy) {
      submitting = busy;
      setFormDisabled(busy);
      if (busy) setChildren(submitButton, spinner(t('join.checkingCode')));
      else setChildren(submitButton, icon('shield'), t('join.submit'));
    }

    function showError(message, { shake = false } = {}) {
      errorEl.textContent = message;
      errorEl.classList.add('show');
      if (shake) {
        otpBox.classList.remove('shake');
        void otpBox.offsetWidth;
        otpBox.classList.add('shake');
        haptic(35);
      }
    }

    function clearError() {
      errorEl.textContent = '';
      errorEl.classList.remove('show');
    }

    function clearOtp() {
      for (const input of otpInputs) input.value = '';
      otpInputs[0].focus({ preventScroll: true });
    }

    function scheduleAutoSubmit() {
      if (autoTimerId) clearTimeout(autoTimerId);
      if (getCode().length !== 6 || submitting || Date.now() < lockedUntil || destroyed) return;
      autoTimerId = setTimeout(() => {
        if (destroyed || submitting || viewer !== 'pairing') return;
        if (getCode().length === 6 && Date.now() >= lockedUntil) {
          if (typeof form.requestSubmit === 'function') form.requestSubmit();
          else form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        }
      }, 130);
    }

    function setDigits(digits, startIndex = 0) {
      const clean = toLatinDigitsClient(digits).replace(/\D/g, '').slice(0, 6 - startIndex);
      let position = startIndex;
      for (const char of clean) {
        if (position > 5) break;
        otpInputs[position].value = char;
        position += 1;
      }
      const focusIndex = Math.min(position, 5);
      otpInputs[focusIndex].focus({ preventScroll: true });
      try {
        otpInputs[focusIndex].select();
      } catch {
        // Ignore select errors.
      }
      scheduleAutoSubmit();
    }

    otpInputs.forEach((input, index) => {
      input.addEventListener('input', () => {
        const digits = toLatinDigitsClient(input.value).replace(/\D/g, '');
        clearError();
        if (digits.length > 1) {
          for (const item of otpInputs) item.value = '';
          setDigits(digits, index === 0 ? 0 : index);
          return;
        }
        input.value = digits;
        if (digits && index < 5) otpInputs[index + 1].focus({ preventScroll: true });
        scheduleAutoSubmit();
      });

      input.addEventListener('keydown', (event) => {
        if (event.key === 'Backspace') {
          clearError();
          if (input.value) {
            input.value = '';
            event.preventDefault();
          } else if (index > 0) {
            otpInputs[index - 1].value = '';
            otpInputs[index - 1].focus({ preventScroll: true });
            event.preventDefault();
          }
        } else if (event.key === 'ArrowLeft' && index > 0) {
          otpInputs[index - 1].focus({ preventScroll: true });
          event.preventDefault();
        } else if (event.key === 'ArrowRight' && index < 5) {
          otpInputs[index + 1].focus({ preventScroll: true });
          event.preventDefault();
        }
      });

      input.addEventListener('focus', () => {
        try {
          input.select();
        } catch {
          // Ignore select errors.
        }
      });
    });

    otpBox.addEventListener('paste', (event) => {
      const text = (event.clipboardData || window.clipboardData)?.getData('text') || '';
      const digits = toLatinDigitsClient(text).replace(/\D/g, '').slice(0, 6);
      if (!digits) return;
      event.preventDefault();
      clearError();
      for (const input of otpInputs) input.value = '';
      setDigits(digits, 0);
    });

    function startLock(seconds) {
      clearTimer(lockTimerId);
      lockedUntil = Date.now() + Math.max(1, Number(seconds) || 60) * 1000;
      setFormDisabled(true);
      setChildren(submitButton, icon('lock'), t('join.lockedButton'));
      const tick = () => {
        const left = Math.ceil((lockedUntil - Date.now()) / 1000);
        if (left <= 0) {
          clearTimer(lockTimerId);
          lockTimerId = null;
          lockedUntil = 0;
          setFormDisabled(false);
          setChildren(submitButton, icon('shield'), t('join.submit'));
          for (const input of otpInputs) input.value = '';
          showError(t('join.lockFinished'));
          otpInputs[0].focus({ preventScroll: true });
          return;
        }
        showError(t('join.lockCountdown', { time: formatCountdown(left) }));
      };
      tick();
      lockTimerId = setInterval(tick, 1000);
      timers.add(lockTimerId);
    }

    const form = h('form', { class: 'pair-form', novalidate: true },
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'guestName' }, t('join.nameLabel')),
        nameInput
      ),
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'otp-0' }, t('join.otpLabel')),
        otpBox
      ),
      errorEl,
      submitButton
    );
    otpInputs[0].id = 'otp-0';

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitting || destroyed) return;
      if (Date.now() < lockedUntil) {
        showError(t('join.lockedError'));
        return;
      }

      const entered = getCode();
      if (entered.length !== 6) {
        showError(t('join.codeMustBe6'), { shake: true });
        const empty = otpInputs.find((input) => !input.value) || otpInputs[0];
        empty.focus({ preventScroll: true });
        return;
      }

      clearError();
      const name = saveDeviceName(nameInput.value) || guessDevice().label;
      setSubmitting(true);

      try {
        const data = await api(`/api/rooms/${code}/pair`, {
          method: 'POST',
          body: {
            code: entered,
            name,
            type: guessDevice().label
          }
        });
        if (destroyed) return;
        guestToken = data.guestToken;
        storageSet(tokenKey(code), guestToken);
        toast(t('join.pairedToast'), 'success', 3000);
        playChime();
        haptic(26);
        enterRoom(data, { justPaired: true });
      } catch (error) {
        if (destroyed) return;
        setSubmitting(false);

        if (error.code === 'PAIR_LOCKED' || error.status === 429) {
          startLock(error.data?.retryAfter || 60);
          return;
        }
        if (error.code === 'ALREADY_PAIRED' || error.status === 409) {
          showError(error.message || t('join.alreadyPairedShort'), { shake: true });
          later(() => {
            if (!destroyed) renderAlreadyPaired(info);
          }, 1300);
          return;
        }
        if (error.status === 404 || error.code === 'ROOM_NOT_FOUND') {
          renderMissingRoom(error.message);
          return;
        }
        if (error.code === 'INVALID_CODE') {
          showError(error.message || t('join.invalidCodeFallback'), { shake: true });
          clearOtp();
          return;
        }
        showError(error.message || t('join.connectFailed'));
      }
    });

    const page = h('div', { class: 'pair-page' },
      h('div', { class: 'page-head' },
        h('a', { class: 'back-link', href: '/receive', dataset: { link: '' } }, icon('arrowRight'), t('join.backToOther')),
        h('span', { class: 'eyebrow eyebrow-sm' }, icon('shield'), t('join.eyebrow'))
      ),
      h('section', { class: 'center-stage' },
        h('div', { class: 'card pair-card' },
          h('div', { class: 'pair-sender' },
            h('div', { class: 'avatar avatar-sender' }, icon(hostIcon)),
            h('div', { class: 'pair-sender-text' },
              h('span', { class: 'status-label' }, t('join.requestingTo')),
              h('h1', { class: 'pair-sender-name', dir: 'auto' }, info.host?.name || t('device.hostFallback')),
              h('p', { class: 'conn-sub' },
                info.host?.type || t('common.deviceFallback'),
                t('join.roomCodeInline'),
                h('code', { dir: 'ltr' }, info.displayCode)
              )
            ),
            h('span', { class: 'secure-chip' }, icon('shield'), t('join.secureChip'))
          ),
          h('div', { class: 'pair-steps', 'aria-hidden': 'true' },
            h('span', { class: 'pair-step is-done' }, icon('check'), t('join.stepQrDone')),
            h('i', null),
            h('span', { class: 'pair-step is-active' }, h('b', null, faNum(2)), t('join.stepCode'))
          ),
          h('div', { class: 'pair-body' },
            h('h2', null, t('join.codeHeading')),
            h('p', { class: 'pair-desc' }, t('join.codeDesc')),
            form
          ),
          h('details', { class: 'pair-help' },
            h('summary', null, icon('info'), t('join.helpSummary')),
            h('p', null, t('join.helpText'))
          )
        ),
        h('p', { class: 'center-note' }, t('join.wrongRoom'), h('a', { href: '/receive', dataset: { link: '' } }, t('common.joinAnother')))
      )
    );

    root.replaceChildren(page);
    refs = { form, otpInputs, errorEl, submitButton };

    later(() => {
      if (destroyed || viewer !== 'pairing') return;
      const target = otpInputs.find((input) => !input.value) || otpInputs[0];
      target.focus({ preventScroll: true });
    }, 160);
  }

  // -------------------------------------------------------------------------
  // Shared room (handled by room.js for both host and guest)
  // -------------------------------------------------------------------------
  function enterRoom(state, { justPaired = false } = {}) {
    if (destroyed) return;
    destroyActiveRoom();
    viewer = 'room';
    refs = {};
    room = state.room;

    activeRoom = mountRoom({
      root,
      token: guestToken,
      role: 'guest',
      room: state.room,
      items: state.items || [],
      limits: state.limits,
      onClosed: ({ reason, byMe, lost }) => {
        activeRoom = null;
        handleRoomGone(reason, { byMe, lost });
      }
    });

    void justPaired;
  }

  // -------------------------------------------------------------------------
  // Room ended / access lost
  // -------------------------------------------------------------------------
  function handleRoomGone(reason, { byMe = false, lost = false } = {}) {
    if (destroyed || viewer === 'gone') return;
    destroyActiveRoom();
    storageRemove(tokenKey(code));
    room = null;
    refs = {};
    viewer = 'gone';
    document.title = t('common.endedTitle');

    let title = t('sender.endedTitle');
    let message = byMe ? t('join.goneByMe') : t('join.goneByPeer');
    if (reason === 'expired' || lost) {
      title = t('join.goneExpiredTitle');
      message = t('join.goneExpiredText');
    }

    root.replaceChildren(
      errorState({
        iconName: reason === 'expired' || lost ? 'clock' : 'power',
        title,
        message,
        actionLabel: t('common.joinAnother'),
        href: '/receive'
      })
    );
  }

  // -------------------------------------------------------------------------
  // Start
  // -------------------------------------------------------------------------
  void boot();

  return cleanup;
}
