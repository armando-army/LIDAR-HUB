const picture = document.querySelector('#picture');
const status = document.querySelector('#status');
const toolbar = document.querySelector('#toolbar');
const controls = document.querySelector('#controls');
const toggle = document.querySelector('#toggle');
const fullscreen = document.querySelector('#fullscreen');
const file = document.querySelector('#file');
const demo = new URL('../../thumbnails/vidrio-3d.png', import.meta.url).href;

let source = demo;
let uploadId = 0;
let renderEffect = () => {};

function showStatus(message) {
  status.textContent = message;
  status.hidden = !message;
}

function showControls(open) {
  controls.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
}

function settings() {
  const options = {};
  for (const input of controls.elements) {
    if (!input.name) continue;
    if (input.type === 'range') {
      options[input.name] = input.valueAsNumber;
      input.nextElementSibling.value = input.value;
    } else {
      options[input.name] = input.type === 'checkbox' ? input.checked : input.value;
    }
  }
  return options;
}

controls.addEventListener('submit', event => event.preventDefault());
controls.addEventListener('input', () => renderEffect());
controls.addEventListener('reset', () => requestAnimationFrame(renderEffect));
toggle.addEventListener('click', () => showControls(controls.hidden));
fullscreen.addEventListener('click', async () => {
  try {
    await document.documentElement.requestFullscreen();
  } catch {
    showStatus('El navegador no pudo abrir la pantalla completa.');
  }
});
document.addEventListener('fullscreenchange', () => {
  toolbar.hidden = Boolean(document.fullscreenElement);
  showControls(false);
});
document.addEventListener('keydown', event => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.key.toLowerCase() !== 'm') return;
  if (event.target.matches('input, select, textarea, [contenteditable]')) return;
  const clean = !toolbar.hidden;
  toolbar.hidden = clean;
  showControls(false);
});

file.addEventListener('change', async () => {
  const imageFile = file.files[0];
  file.value = '';
  if (!imageFile) return;
  const id = ++uploadId;
  const url = URL.createObjectURL(imageFile);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    if (id === uploadId) showStatus('No se pudo abrir esa imagen.');
    return;
  }
  if (id !== uploadId) {
    URL.revokeObjectURL(url);
    return;
  }
  if (source !== demo) URL.revokeObjectURL(source);
  source = url;
  showStatus('');
  renderEffect();
});

async function start() {
  try {
    const [{ createElement }, { createRoot }, { default: DitherVeil }] = await Promise.all([
      import('react'),
      import('react-dom/client'),
      import('./effect.mjs')
    ]);
    if (!document.createElement('canvas').getContext('webgl2')) {
      showStatus('DITHER necesita un navegador con WebGL 2 habilitado.');
      return;
    }
    const root = createRoot(picture, {
      onUncaughtError: () => showStatus('No se pudo iniciar el efecto DITHER.')
    });
    renderEffect = () => root.render(createElement(DitherVeil, { ...settings(), src: source }));
    renderEffect();
    showStatus('');
  } catch {
    showStatus('No se pudieron cargar los recursos de DITHER. Revisá la conexión y recargá.');
  }
}

start();
