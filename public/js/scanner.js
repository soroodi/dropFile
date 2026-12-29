// QR helpers: decode from a photo (works on plain HTTP LAN) and live camera
// scanning (requires a secure context: HTTPS or localhost).

import { h, icon, openModal, toLatinDigitsClient, toast } from './core.js';
import { t } from './i18n.js';

const ROOM_CODE_RE = /^[2-9A-HJ-NP-Z]{8}$/;

export function normalizeRoomCodeClient(value) {
  return toLatinDigitsClient(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatRoomCodeClient(value) {
  const code = normalizeRoomCodeClient(value);
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function isValidRoomCodeClient(value) {
  return ROOM_CODE_RE.test(String(value || ''));
}

export function roomCodeFromQrText(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;

  const direct = normalizeRoomCodeClient(text);
  if (direct.length === 8 && isValidRoomCodeClient(direct)) return direct;

  // URLs like https://192.168.1.5:3000/r/ABCD2345
  const match = text.match(/\/r\/([A-Za-z0-9-]{6,20})/i);
  if (match) {
    const code = normalizeRoomCodeClient(match[1]);
    if (isValidRoomCodeClient(code)) return code;
  }

  try {
    const url = new URL(text);
    for (const key of ['room', 'code', 'r']) {
      const param = url.searchParams.get(key);
      if (!param) continue;
      const code = normalizeRoomCodeClient(param);
      if (isValidRoomCodeClient(code)) return code;
    }
  } catch {
    // Not a URL.
  }

  return null;
}

export function liveScanSupported() {
  return Boolean(
    window.isSecureContext &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window.jsQR === 'function'
  );
}

async function loadImage(file) {
  if (typeof window.createImageBitmap === 'function') {
    try {
      const bitmap = await window.createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // Ignore.
          }
        }
      };
    } catch {
      // Fall back to <img> decoding below.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
      img.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      cleanup: () => URL.revokeObjectURL(url)
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/**
 * Reads a QR code from an image file (photo, screenshot...). This does not
 * need camera permissions or HTTPS, so it also works over a plain LAN address.
 */
export async function decodeQrFromImageFile(file) {
  if (!file || typeof window.jsQR !== 'function') return null;
  const loaded = await loadImage(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const longest = Math.max(loaded.width, loaded.height);
    if (!longest) return null;

    const passes = [
      { maxSide: 1600, inversion: 'dontInvert' },
      { maxSide: 1000, inversion: 'attemptBoth' },
      { maxSide: 640, inversion: 'attemptBoth' }
    ];

    for (const pass of passes) {
      const scale = Math.min(1, pass.maxSide / longest);
      const width = Math.max(1, Math.round(loaded.width * scale));
      const height = Math.max(1, Math.round(loaded.height * scale));
      canvas.width = width;
      canvas.height = height;
      context.clearRect(0, 0, width, height);
      context.drawImage(loaded.source, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height);
      const result = window.jsQR(pixels.data, width, height, { inversionAttempts: pass.inversion });
      if (result && result.data) return roomCodeFromQrText(result.data) || { raw: result.data };
    }
    return null;
  } finally {
    loaded.cleanup();
  }
}

function cameraErrorMessage(error) {
  const name = error && error.name;
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return t('scanner.cameraDenied');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return t('scanner.cameraNotFound');
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return t('scanner.cameraBusy');
  }
  return t('scanner.cameraOpenFailed');
}

/**
 * Opens a scanner modal. Live camera is tried first; taking a photo is always
 * available as a fallback. onDetected receives a normalized 8-char room code.
 */
export function openQrScanner({ onDetected, onDismiss } = {}) {
  const titleId = `scanner-title-${Date.now()}`;
  let stopped = false;
  let detected = false;
  let stream = null;
  let scanTimer = null;

  const video = h('video', {
    class: 'scanner-video',
    playsinline: true,
    muted: true,
    autoplay: true,
    'aria-label': t('scanner.videoAria')
  });
  const statusText = h('p', { class: 'scanner-status', role: 'status' }, t('scanner.openingCamera'));
  const stageMessage = h('div', { class: 'scanner-overlay', hidden: true });
  const photoInput = h('input', {
    type: 'file',
    accept: 'image/*',
    capture: 'environment',
    class: 'sr-only',
    'aria-label': t('scanner.photoAria')
  });

  const closeButton = h('button', {
    class: 'icon-btn',
    type: 'button',
    'aria-label': t('scanner.closeAria'),
    onClick: () => modal.close('close')
  }, icon('x'));

  const photoLabel = h('label', { class: 'btn btn-soft scanner-photo-btn' },
    icon('camera'),
    h('span', null, t('scanner.photoBtn')),
    photoInput
  );

  const content = h('div', { class: 'scanner-modal' },
    h('div', { class: 'modal-head' },
      h('div', null,
        h('span', { class: 'eyebrow eyebrow-sm' }, icon('scan'), t('scanner.eyebrow')),
        h('h2', { id: titleId, class: 'modal-title' }, t('scanner.title'))
      ),
      closeButton
    ),
    h('div', { class: 'scanner-stage' },
      video,
      h('div', { class: 'scanner-frame', 'aria-hidden': 'true' },
        h('span', { class: 'corner corner-tl' }),
        h('span', { class: 'corner corner-tr' }),
        h('span', { class: 'corner corner-bl' }),
        h('span', { class: 'corner corner-br' }),
        h('span', { class: 'scanner-line' })
      ),
      stageMessage,
      h('div', { class: 'scanner-loading', 'aria-hidden': 'true' }, h('span', { class: 'spinner spinner-sm' }))
    ),
    h('div', { class: 'scanner-footer' },
      statusText,
      h('div', { class: 'scanner-actions' }, photoLabel),
      h('p', { class: 'scanner-hint' }, t('scanner.hint'))
    )
  );

  let modal;
  let loadingEl;

  function stopStream() {
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore.
        }
      }
      stream = null;
    }
    try {
      video.pause();
    } catch {
      // Ignore.
    }
    video.srcObject = null;
  }

  function teardown() {
    stopped = true;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = null;
    stopStream();
  }

  function setStatus(message, kind = 'info') {
    statusText.textContent = message;
    statusText.dataset.kind = kind;
  }

  function showOverlay(message, kind = 'error') {
    stageMessage.replaceChildren(
      icon(kind === 'error' ? 'alert' : 'camera'),
      h('span', null, message)
    );
    stageMessage.hidden = false;
    stageMessage.dataset.kind = kind;
    if (loadingEl) loadingEl.hidden = true;
  }

  function succeed(code) {
    if (detected || stopped) return;
    detected = true;
    teardown();
    modal.close('detected');
    if (typeof onDetected === 'function') onDetected(code);
  }

  function handleDecodedText(text) {
    const parsed = roomCodeFromQrText(text);
    if (!parsed) {
      setStatus(t('scanner.notDropFile'), 'error');
      return;
    }
    if (typeof parsed === 'object') {
      setStatus(t('scanner.notDropFile'), 'error');
      return;
    }
    succeed(parsed);
  }

  async function handlePhoto(file) {
    if (!file) return;
    setStatus(t('scanner.readingImage'), 'info');
    try {
      const result = await decodeQrFromImageFile(file);
      if (!result) {
        setStatus(t('scanner.noQrInImage'), 'error');
        return;
      }
      if (typeof result === 'object' && result.raw) {
        handleDecodedText(result.raw);
        return;
      }
      succeed(result);
    } catch {
      setStatus(t('scanner.imageReadFailed'), 'error');
    }
  }

  photoInput.addEventListener('change', () => {
    const file = photoInput.files && photoInput.files[0];
    photoInput.value = '';
    void handlePhoto(file);
  });

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let lastScanAt = 0;

  function scanTick() {
    if (stopped) return;
    const now = performance.now();
    if (video.readyState >= 2 && video.videoWidth && now - lastScanAt >= 85) {
      lastScanAt = now;
      try {
        const longest = Math.max(video.videoWidth, video.videoHeight);
        const scale = Math.min(1, 900 / longest);
        const width = Math.max(1, Math.round(video.videoWidth * scale));
        const height = Math.max(1, Math.round(video.videoHeight * scale));
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        context.drawImage(video, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height);
        const result = window.jsQR(pixels.data, width, height, { inversionAttempts: 'dontInvert' });
        if (result && result.data) {
          handleDecodedText(result.data);
          if (detected) return;
        }
      } catch {
        // A single bad frame should never stop scanning.
      }
    }
    scanTimer = setTimeout(scanTick, 70);
  }

  async function startCamera() {
    if (stopped) return;
    if (!liveScanSupported()) {
      showOverlay(t('scanner.liveUnavailableOverlay'), 'info');
      setStatus(t('scanner.liveNeedsHttps'), 'warn');
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      });
      if (stopped) {
        stopStream();
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => {});
      if (loadingEl) loadingEl.hidden = true;
      setStatus(t('scanner.keepInFrame'), 'info');
      scanTick();
    } catch (error) {
      stopStream();
      const message = cameraErrorMessage(error);
      showOverlay(message, 'error');
      setStatus(t('scanner.cameraFailedStatus'), 'warn');
    }
  }

  modal = openModal(content, {
    className: 'modal-scanner',
    labelledBy: titleId,
    onClose: () => {
      teardown();
      if (!detected && typeof onDismiss === 'function') onDismiss();
    }
  });
  loadingEl = content.querySelector('.scanner-loading');

  setTimeout(() => {
    closeButton.focus({ preventScroll: true });
    void startCamera();
  }, 60);

  return modal;
}

export function showScannerUnavailableToast() {
  toast(t('scanner.unavailableToast'), 'warn');
}
