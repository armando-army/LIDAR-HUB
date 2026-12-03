import { installGamepad } from './gamepad.mjs?v=5';
import { installProjection } from './projection.mjs?v=2';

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

let source = demo;
let video = null;
let pendingUpload;
const redraw = new EventTarget();
let renderEffect = () => {};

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
controls.addEventListener('input', event => {
  if (event.target.name in placement) placement[event.target.name] = event.target.valueAsNumber;
  renderEffect();
});
controls.addEventListener('reset', () => requestAnimationFrame(() => {
  resetPlacement();
}));

function syncMediaPlacement(values) {
  let changed = false;
  for (const [name, value] of Object.entries(values)) {
    const input = controls.elements.namedItem(name);
    placement[name] = Math.min(Number(input.max), Math.max(Number(input.min), value));
    const quantized = String(Math.round(placement[name]));
    if (input.value !== quantized) {
      input.value = quantized;
      changed = true;
    }
  }
  return changed;
}

const resetPlacement = () => {
  syncMediaPlacement({ mediaScale: 100, mediaX: 0, mediaY: 0 });
  renderEffect();
};

document.querySelector('#resetMedia').onclick = resetPlacement;
usbToggle.onclick = () => showUsb(usbPanel.hidden);
document.querySelector('#usbClose').onclick = () => showUsb(false);
const cancelUsbLearning = installGamepad({
  onMove({x, y}) {
    if (syncMediaPlacement({mediaX: placement.mediaX + x, mediaY: placement.mediaY + y})) renderEffect();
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
toggle.addEventListener('click', () => showControls(controls.hidden));
new ResizeObserver(() => {
  const bottom = toolbar.getBoundingClientRect().bottom;
  controls.style.setProperty('--settings-top', (bottom + 10) + 'px');
}).observe(toolbar);

const projection = installProjection({
  wake: () => redraw.dispatchEvent(new Event('redraw')),
  onMode: hide => {
    toolbar.hidden = hide;
    showControls(false);
    showUsb(false);
  },
  onError: showStatus
});

function syncPlayback() {
  playback.hidden = !video;
  playback.textContent = video?.paused ? 'Reproducir video' : 'Pausar video';
}

async function play(clip) {
  try {
    await clip.play();
    if (clip === video) showStatus('');
  } catch {
    if (clip === video) showStatus('Presioná Reproducir video para iniciar.');
  }
}

playback.addEventListener('click', () => {
  if (video?.paused) play(video);
  else video?.pause();
});

function release(clip, url) {
  if (clip) {
    clip.pause();
    clip.removeAttribute('src');
    clip.load();
  }
  URL.revokeObjectURL(url);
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
  pendingUpload?.abort();
  const upload = new AbortController();
  pendingUpload = upload;
  const url = URL.createObjectURL(mediaFile);
  const isVideo = mediaFile.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(mediaFile.name);
  const clip = isVideo ? document.createElement('video') : null;
  try {
    if (clip) {
      Object.assign(clip, { muted: true, playsInline: true, loop: true, preload: 'auto' });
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

async function start() {
  try {
    const [{ createElement }, { createRoot }, { default: DitherVeil }] = await Promise.all([
      import('react'),
      import('react-dom/client'),
      import('./effect.mjs?v=4')
    ]);
    if (!document.createElement('canvas').getContext('webgl2')) {
      showStatus('DITHER necesita un navegador con WebGL 2 habilitado.');
      return;
    }
    const root = createRoot(picture, {
      onUncaughtError: () => showStatus('No se pudo iniciar el efecto DITHER.')
    });
    renderEffect = () => root.render(createElement(DitherVeil, {
      ...settings(), src: source, video, projection, redraw
    }));
    renderEffect();
    showStatus('');
  } catch {
    showStatus('No se pudieron cargar los recursos de DITHER. Revisá la conexión y recargá.');
  }
}

start();
