'use strict';

const panoramicSize = Object.freeze({width:7680, height:1080});
const outputCount = 4;

function createFourOutputs(stage) {
  const toggle = document.getElementById('wall-toggle');
  const panel = document.getElementById('wall-panel');
  const message = document.getElementById('wall-message');
  const identify = document.getElementById('wall-identify');
  const slots = Array.from(panel.querySelectorAll('[data-output]'), button =>
    ({button, window:null, draw:null}));
  let active = false;
  let identifying = false;
  let lastFrame = -Infinity;
  let render;

  function refresh() {
    for (const [index, slot] of slots.entries()) {
      if (slot.window?.closed) {
        slot.window = null;
        slot.draw = null;
      }
      const label = slot.window
        ? `Salida ${index + 1} · ${slot.draw ? 'enfocar' : 'conectando'}`
        : `Abrir salida ${index + 1}`;
      if (slot.button.textContent !== label) slot.button.textContent = label;
    }
  }

  function setActive(enabled) {
    active = enabled;
    toggle.setAttribute('aria-pressed', String(active));
    stage.classList.toggle('panorama', active);
    panel.hidden = !active;
    message.textContent = '';
    if (!active) {
      for (const slot of slots) {
        slot.window?.close();
        slot.window = null;
        slot.draw = null;
      }
      identifying = false;
      identify.setAttribute('aria-pressed', 'false');
    }
    refresh();
  }

  toggle.addEventListener('click', () => setActive(!active));
  identify.addEventListener('click', () => {
    identifying = !identifying;
    identify.setAttribute('aria-pressed', String(identifying));
  });
  for (const [index, slot] of slots.entries()) {
    slot.button.addEventListener('click', () => {
      if (slot.window && !slot.window.closed) {
        slot.window.focus();
        return;
      }
      const url = new URL('output.html', location.href);
      url.searchParams.set('n', index + 1);
      const popup = window.open(url, '_blank', 'popup,width=800,height=500');
      if (!popup) {
        message.textContent = 'Permití las ventanas emergentes del Hub y volvé a abrir esta salida.';
        return;
      }
      slot.window = popup;
      slot.draw = null;
      message.textContent = '';
      refresh();
    });
  }

  // An output can drive the master even when the controller window is hidden.
  // The shared clock coalesces competing animation callbacks into one render.
  function tick() {
    const time = performance.now();
    if (!render || time - lastFrame < 1000 / 75) return;
    lastFrame = time;
    render(time);
  }

  window.textScrollWall = {
    connect(child, number, draw) {
      const slot = slots[number - 1];
      if (!active || slot?.window !== child || typeof draw !== 'function') return false;
      slot.draw = draw;
      refresh();
      return true;
    },
    disconnect(child, number) {
      const slot = slots[number - 1];
      if (slot?.window === child) slot.draw = null;
    },
    tick(child, number) {
      if (slots[number - 1]?.window === child) tick();
    }
  };

  window.addEventListener('pagehide', () => setActive(false));

  return {
    get active() { return active; },
    start(callback) {
      render = callback;
      function drive() {
        tick();
        requestAnimationFrame(drive);
      }
      requestAnimationFrame(drive);
    },
    publish(source) {
      if (!active) return;
      for (const [index, slot] of slots.entries()) {
        if (!slot.draw || slot.window.closed) continue;
        try {
          slot.draw(source, index, identifying);
        } catch (error) {
          slot.draw = null;
          message.textContent = `Se perdió la salida ${index + 1}. Cerrá esa ventana y volvé a abrirla.`;
          console.error(error);
        }
      }
      refresh();
    }
  };
}

function startFourOutput(number) {
  const byId = id => document.getElementById(id);
  const stage = byId('work');
  const view = byId('projectionView');
  const slate = byId('output-number');
  const status = byId('output-status');
  const crop = document.createElement('canvas');
  const ctx = crop.getContext('2d', {alpha:false});
  const mapper = createProjectionMapper(stage, `text-scroll-distort.projection.output-${number}.v1`);
  const drawProjection = createProjectionRenderer(view, mapper, true);
  const empty = [0, 0, 0];
  let connected = false;

  function drawFrame(source, index, identifying) {
    const left = Math.round(source.width * index / outputCount);
    const right = Math.round(source.width * (index + 1) / outputCount);
    const width = right - left;
    if (!width || !source.height) return;
    if (crop.width !== width || crop.height !== source.height) {
      crop.width = width;
      crop.height = source.height;
    }
    ctx.drawImage(source, left, 0, width, crop.height, 0, 0, width, crop.height);
    drawProjection(crop, empty, empty, false, width, crop.height, 0, 0, 0, 1);
    slate.hidden = !identifying;
  }

  document.title = `Salida ${number} · Text Scroll Distort`;
  slate.textContent = number;
  byId('output-label').textContent = `Salida ${number} de ${outputCount}`;
  mapper.show(true);
  mapper.show(false);
  new ResizeObserver(mapper.resize).observe(stage);

  function controller() {
    try { return window.opener?.textScrollWall; }
    catch { return null; }
  }

  function drive() {
    const parent = controller();
    if (!parent) {
      status.textContent = 'Abrí esta salida desde el panel 4 salidas.';
      return;
    }
    if (!connected) {
      connected = parent.connect(window, number, drawFrame);
      status.textContent = connected ? '' : 'Esperando conexión…';
    }
    if (connected) parent.tick(window, number);
    requestAnimationFrame(drive);
  }
  requestAnimationFrame(drive);
  window.addEventListener('pagehide', () => controller()?.disconnect(window, number));

  async function fullscreen(editing) {
    if (!document.fullscreenElement) {
      try { await stage.requestFullscreen(); }
      catch {
        status.textContent = 'No se pudo activar pantalla completa. Probá desde esta ventana.';
      }
    }
    mapper.show(editing);
    view.focus();
  }
  byId('output-fullscreen').onclick = () => fullscreen(false);
  byId('output-mapping').onclick = () => fullscreen(true);
  byId('mapHide').onclick = () => { mapper.show(false); view.focus(); };
  byId('mapExit').onclick = () => {
    mapper.show(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(console.warn);
  };
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) mapper.show(false);
    mapper.resize();
  });
  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.matches('input, select, textarea, [contenteditable]')) return;
    if (mapper.nudge(event) || event.repeat) return;
    const key = event.key.toLowerCase();
    if (key === 'f') {
      event.preventDefault();
      if (document.fullscreenElement) byId('mapExit').click();
      else fullscreen(false);
    }
    if (key === 'm') {
      event.preventDefault();
      if (document.fullscreenElement) mapper.show(!mapper.editing);
      else fullscreen(true);
    }
  });
}
