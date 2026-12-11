import { installGamepad } from './gamepad.mjs?v=23';
import { createTwoOutputs } from './two-outputs.mjs?v=23';
import { installProjection } from './projection.mjs?v=23';

const picture = document.querySelector('#picture');
const status = document.querySelector('#status');
const toolbar = document.querySelector('#toolbar');
const controls = document.querySelector('#controls');
const usbPanel = document.querySelector('#usbPanel');
const usbToggle = document.querySelector('#usbToggle');
const placement = { mediaScale: 100, mediaX: 0, mediaY: 0 };
const toggle = document.querySelector('#toggle');
const playback = document.querySelector('#playback');
const file = document.querySelector('#file');
const demo = new URL('../../thumbnails/vidrio-3d.png', import.meta.url).href;
const defaultVideo = new URL('./vlad-cromo.mp4', import.meta.url).href;
const defaultMask = new URL('./vlad-cromo-mask.mp4', import.meta.url).href;

let source = demo;
let video = null;
let pendingUpload;
let pendingDefaults;
const redraw = new EventTarget();
const joystick = {x: 0.5, y: 0.5, active: false};
const outputs = createTwoOutputs({ wake: () => redraw.dispatchEvent(new Event('redraw')) });
let renderEffect = () => {};
let maskMedia = null;
let pendingMask;
const backgroundButton = document.querySelector('#wavesBackground');
const maskFile = document.querySelector('#maskFile');
const maskLabel = document.querySelector('#maskLabel');
const removeMask = document.querySelector('#removeMask');
const playMask = document.querySelector('#playMask');
const invertMask = document.querySelector('#invertMask');

invertMask.onclick = () => {
  const inverted = invertMask.getAttribute('aria-pressed') === 'true';
  invertMask.setAttribute('aria-pressed', String(!inverted));
  renderEffect();
};

function syncMaskControls() {
  maskLabel.textContent = maskMedia ? 'Cambiar máscara' : 'Cargar máscara';
  removeMask.hidden = !maskMedia;
  invertMask.hidden = !maskMedia;
  playMask.hidden = true;
}

backgroundButton.onclick = () => {
  const active = backgroundButton.getAttribute('aria-pressed') === 'true';
  backgroundButton.setAttribute('aria-pressed', String(!active));
  renderEffect();
};

function imageHasAlpha(image) {
  const probe = document.createElement('canvas');
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
  probe.width = Math.max(1, Math.round(image.naturalWidth * scale));
  probe.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = probe.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, probe.width, probe.height);
  const data = context.getImageData(0, 0, probe.width, probe.height).data;
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] < 255) return true;
  }
  return false;
}

playMask.onclick = async () => {
  const mask = maskMedia;
  if (!mask?.video) return;
  try {
    await mask.video.play();
    if (mask === maskMedia) {
      playMask.hidden = true;
      showStatus('');
    }
  } catch {
    if (mask === maskMedia) {
      playMask.hidden = false;
      showStatus('Presioná Reproducir máscara para iniciar el video.');
    }
  }
};

maskFile.onchange = async () => {
  const input = maskFile.files[0];
  maskFile.value = '';
  if (!input) return;
  pendingDefaults?.abort();
  pendingMask?.abort();
  const upload = new AbortController();
  pendingMask = upload;
  const url = URL.createObjectURL(input);
  const clip = isVideoFile(input) ? createVideo() : null;
  try {
    let image = clip;
    let hasAlpha = false;
    if (clip) {
      await waitForVideo(clip, url, upload.signal);
    } else {
      image = new Image();
      image.src = url;
      await image.decode();
      if (!upload.signal.aborted) hasAlpha = imageHasAlpha(image);
    }
    if (upload.signal.aborted) {
      release(clip, url);
      return;
    }
    if (maskMedia?.video) release(maskMedia.video, maskMedia.url);
    maskMedia = { image, hasAlpha, video: clip, url };
    if (!clip) URL.revokeObjectURL(url);
    syncMaskControls();
    showStatus('');
    renderEffect();
    if (clip) playMask.onclick();
  } catch {
    release(clip, url);
    if (!upload.signal.aborted) showStatus(clip
      ? 'No se pudo abrir el video de máscara. Probá con MP4 (H.264) o WebM.'
      : 'No se pudo cargar la máscara.');
  } finally {
    if (pendingMask === upload) pendingMask = null;
  }
};

removeMask.onclick = () => {
  pendingMask?.abort();
  if (maskMedia?.video) release(maskMedia.video, maskMedia.url);
  maskMedia = null;
  syncMaskControls();
  showStatus('');
  renderEffect();
};

function showStatus(message) {
  status.textContent = message;
  status.hidden = !message;
}

function showUsb(open) {
  usbPanel.hidden = !open;
  usbToggle.setAttribute('aria-expanded', String(open));
  if (open) showControls(false);
  else cancelUsbLearning();
}

function showControls(open) {
  if (open) showUsb(false);
  controls.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
}

function settings() {
  const options = {};
  for (const input of controls.elements) {
    if (!input.name) continue;
    if (input.type === 'range') {
      options[input.name] = input.valueAsNumber;
      input.nextElementSibling.value = input.value + (input.name in placement ? '%' : '');
    } else {
      options[input.name] = input.type === 'checkbox' ? input.checked : input.value;
    }
  }
  return options;
}

controls.addEventListener('submit', event => event.preventDefault());
controls.addEventListener('input', () => {
  renderEffect();
});
controls.addEventListener('reset', () => requestAnimationFrame(() => {
  resetPlacement();
}));

const resetPlacement = () => {
  for (const [name, value] of Object.entries(placement)) controls.elements.namedItem(name).value = value;
  renderEffect();
};

document.querySelector('#resetMedia').onclick = resetPlacement;
usbToggle.onclick = () => showUsb(usbPanel.hidden);
document.querySelector('#usbClose').onclick = () => showUsb(false);
const cancelUsbLearning = installGamepad({
  readGamepads: outputs.readGamepads,
  allowWhileMapping: () => outputs.connected,
  onMove({x, y}) {
    const width = picture.clientWidth || window.innerWidth || 1;
    const height = picture.clientHeight || window.innerHeight || 1;
    const unit = Math.min(width, height) / 100;
    joystick.x = Math.max(0, Math.min(1, joystick.x + x * unit / width));
    joystick.y = Math.max(0, Math.min(1, joystick.y + y * unit / height));
    joystick.active = true;
    redraw.dispatchEvent(new Event('joystick'));
  },
  onPause() {
    if (!joystick.active) return;
    joystick.active = false;
    redraw.dispatchEvent(new Event('joystick-stop'));
  },
  onWave() {
    redraw.dispatchEvent(new Event('wave'));
  },
  onPattern() {
    const pattern = controls.elements.namedItem('pattern');
    pattern.selectedIndex = (pattern.selectedIndex + 1) % pattern.options.length;
    renderEffect();
  }
});
outputs.setPoll(cancelUsbLearning.poll);
toggle.addEventListener('click', () => showControls(controls.hidden));
new ResizeObserver(() => {
  const bottom = toolbar.getBoundingClientRect().bottom;
  controls.style.setProperty('--settings-top', (bottom + 10) + 'px');
}).observe(toolbar);

const projection = installProjection({
  sharedInput: () => outputs.connected,
  wake: () => redraw.dispatchEvent(new Event('redraw')),
  onMode: hide => {
    toolbar.hidden = hide;
    showControls(false);
    showUsb(false);
    outputs.hidePanel();
  },
  onError: showStatus
});

function syncPlayback() {
  playback.hidden = !video;
  playback.textContent = video?.paused ? 'Reproducir video' : 'Pausar video';
}

function pairedMask(clip) {
  return maskMedia?.primary === clip ? maskMedia.video : null;
}

function alignMask(clip, force = false) {
  const mask = pairedMask(clip);
  if (mask && (force || Math.abs(mask.currentTime - clip.currentTime) > 0.065)) {
    mask.currentTime = clip.currentTime;
  }
}

async function play(clip) {
  const mask = pairedMask(clip);
  try {
    if (mask) alignMask(clip, true);
    await Promise.all([clip.play(), mask?.play()]);
    if (clip === video) showStatus('');
  } catch {
    if (clip === video) {
      if (mask) {
        clip.pause();
        mask.pause();
      }
      showStatus('Presioná Reproducir video para iniciar.');
    }
  }
}

playback.addEventListener('click', () => {
  if (video?.paused) play(video);
  else if (video) {
    video.pause();
    pairedMask(video)?.pause();
    alignMask(video, true);
  }
});

function release(clip, url) {
  if (clip) {
    clip.pause();
    clip.removeAttribute('src');
    clip.load();
  }
  if (url.startsWith('blob:')) URL.revokeObjectURL(url);
}

function isVideoFile(file) {
  return file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
}

function createVideo() {
  const clip = document.createElement('video');
  return Object.assign(clip, { muted: true, playsInline: true, loop: true, preload: 'auto' });
}

function waitForVideo(clip, url, signal) {
  return new Promise((resolve, reject) => {
    const listeners = { once: true, signal };
    clip.addEventListener('loadeddata', resolve, listeners);
    clip.addEventListener('error', reject, listeners);
    signal.addEventListener('abort', reject, { once: true });
    clip.src = url;
  });
}

file.addEventListener('change', async () => {
  const mediaFile = file.files[0];
  file.value = '';
  if (!mediaFile) return;
  pendingDefaults?.abort();
  pendingUpload?.abort();
  const upload = new AbortController();
  pendingUpload = upload;
  const url = URL.createObjectURL(mediaFile);
  const isVideo = isVideoFile(mediaFile);
  const clip = isVideo ? createVideo() : null;
  try {
    if (clip) {
      await waitForVideo(clip, url, upload.signal);
    } else {
      const image = new Image();
      image.src = url;
      await image.decode();
    }
  } catch {
    release(clip, url);
    if (!upload.signal.aborted) showStatus(isVideo
      ? 'No se pudo abrir ese video. Probá con MP4 (H.264) o WebM.'
      : 'No se pudo abrir esa imagen.');
    return;
  }
  if (upload.signal.aborted) {
    release(clip, url);
    return;
  }
  pendingUpload = null;
  if (source !== demo) release(video, source);
  source = url;
  video = clip;
  syncPlayback();
  showStatus('');
  renderEffect();
  if (clip) {
    clip.addEventListener('play', syncPlayback);
    clip.addEventListener('pause', syncPlayback);
    play(clip);
  }
});

async function loadDefaultVideos() {
  const upload = new AbortController();
  pendingDefaults = upload;
  const clip = createVideo();
  const matte = createVideo();
  try {
    await Promise.all([
      waitForVideo(clip, defaultVideo, upload.signal),
      waitForVideo(matte, defaultMask, upload.signal)
    ]);
    if (upload.signal.aborted) {
      release(clip, defaultVideo);
      release(matte, defaultMask);
      return;
    }
    source = defaultVideo;
    video = clip;
    maskMedia = { image: matte, video: matte, url: defaultMask, primary: clip };
    clip.addEventListener('timeupdate', () => alignMask(clip));
    clip.addEventListener('seeking', () => alignMask(clip, true));
    clip.addEventListener('play', syncPlayback);
    clip.addEventListener('pause', syncPlayback);
    syncPlayback();
    syncMaskControls();
    renderEffect();
    play(clip);
  } catch {
    release(clip, defaultVideo);
    release(matte, defaultMask);
    if (!upload.signal.aborted) {
      showStatus('No se pudieron cargar el video y la máscara de VLAD CROMO.');
      upload.abort();
    }
  } finally {
    if (pendingDefaults === upload) pendingDefaults = null;
  }
}

async function start() {
  try {
    const [{ createElement }, { createRoot }, { default: DitherVeil }] = await Promise.all([
      import('react'),
      import('react-dom/client'),
      import('./effect.mjs?v=23')
    ]);
    if (!document.createElement('canvas').getContext('webgl2')) {
      showStatus('DITHER necesita un navegador con WebGL 2 habilitado.');
      return;
    }
    const root = createRoot(picture, {
      onUncaughtError: () => showStatus('No se pudo iniciar el efecto DITHER.')
    });
    renderEffect = () => root.render(createElement(DitherVeil, {
      ...settings(), src: source, video, projection, redraw, joystick, maskMedia, outputs,
      maskInverted: invertMask.getAttribute('aria-pressed') === 'true',
      wavesEnabled: backgroundButton.getAttribute('aria-pressed') === 'true'
    }));
    renderEffect();
    showStatus('');
    if (!pendingUpload && !pendingMask && source === demo && !maskMedia) loadDefaultVideos();
  } catch {
    showStatus('No se pudieron cargar los recursos de DITHER. Revisá la conexión y recargá.');
  }
}

start();
