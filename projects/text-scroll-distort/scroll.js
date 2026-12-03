'use strict';

const byId = id => document.getElementById(id);
const work = byId('work');
const canvas = byId('glcanvas');
const projectionView = byId('projectionView');
const statusLabel = byId('status');
const mapper = createProjectionMapper(work, 'text-scroll-distort.projection.v1');
const fourOutputs = createFourOutputs(work);
const renderProjection = createProjectionRenderer(projectionView, {
  get active() { return !fourOutputs.active && mapper.active; },
  get mesh() { return mapper.mesh; },
  get placement() { return mapper.placement; }
});
const isFullscreen = () => document.fullscreenElement === work || work.classList.contains('clean-view');
const settingsKey = 'text-scroll-distort.settings.v1';
const ranges = {
  speed:[220, ' px/s'], size:[24, '%'], spacing:[0, '%'], height:[50, '%'],
  distortion:[100, '%'], visible:[2, ''], history:[4, ''], brightness:[55, '%']
};
const choices = {
  source:['written', 'mic', 'auto'],
  direction:['left', 'right'],
  effect:['cables', 'cables-fine', 'glitch', 'wave', 'pixel', 'data', 'shuffle']
};
const defaults = {
  written:'TEXT SCROLL DISTORT', source:'written', direction:'left', effect:'cables',
  background:'#000000', ink:'#ffffff', mirrored:false, typeface:null, randomDistortion:false
};
let stored = {};
try { stored = JSON.parse(localStorage.getItem(settingsKey)) ?? {}; } catch {}
const settings = {...defaults};
for (const [key, [fallback]] of Object.entries(ranges)) {
  const input = byId(key);
  const value = Number.isFinite(stored[key]) ? stored[key] : fallback;
  input.value = value;
  settings[key] = Number(input.value);
}
for (const [key, options] of Object.entries(choices)) {
  if (options.includes(stored[key])) settings[key] = stored[key];
  byId(key).value = settings[key];
}
if (typeof stored.written === 'string') settings.written = stored.written;
settings.mirrored = stored.mirrored === true;
settings.randomDistortion = stored.randomDistortion === true;
byId('written').value = settings.written;

function saveSettings() {
  try {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
    statusLabel.textContent = statusLabel.textContent === storageError ? '' : statusLabel.textContent;
  } catch { statusLabel.textContent = storageError; }
}

const typefaces = {
  plex:{style:'italic 700', family:'"Scroll Plex", ui-monospace, monospace'},
  pixel:{style:'400', family:'"Press Start 2P", ui-monospace, monospace'},
  sans:{style:'900', family:'"Arial Black", Arial, sans-serif'},
  serif:{style:'700', family:'Georgia, serif'}
};

function activeTypeface() {
  return settings.typeface || ({shuffle:'pixel', data:'sans'}[settings.effect] ?? 'plex');
}

if (Object.hasOwn(typefaces, stored.typeface)) settings.typeface = stored.typeface;
const typefaceSelect = byId('typeface');
typefaceSelect.value = activeTypeface();
typefaceSelect.onchange = () => {
  settings.typeface = typefaceSelect.value;
  saveSettings();
};

const storageError = 'El navegador no pudo guardar los ajustes.';
const hexPattern = /^#[\da-f]{6}$/i;
const colors = {};
const updateColor = {};
for (const key of ['background','ink']) {
  if (hexPattern.test(stored[key])) settings[key] = stored[key];
  const picker = byId(key);
  const hex = byId(key + '-hex');
  function update(color) {
    settings[key] = color.toLowerCase();
    picker.value = settings[key];
    hex.value = settings[key].toUpperCase();
    hex.removeAttribute('aria-invalid');
    colors[key] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16) / 255);
  }
  updateColor[key] = update;
  update(settings[key]);
  picker.oninput = () => { update(picker.value); saveSettings(); };
  hex.oninput = () => {
    const color = '#' + hex.value.trim().replace(/^#/, '');
    if (hexPattern.test(color)) { update(color); saveSettings(); }
    else hex.setAttribute('aria-invalid', 'true');
  };
  hex.onblur = () => update(settings[key]);
}

function invert() {
  const {background, ink} = settings;
  updateColor.background(ink);
  updateColor.ink(background);
  saveSettings();
}

function syncMirror() {
  for (const button of document.querySelectorAll('[data-mirror]')) {
    button.setAttribute('aria-pressed', String(settings.mirrored));
  }
}

function mirror() {
  settings.mirrored = !settings.mirrored;
  syncMirror();
  saveSettings();
}
syncMirror();
for (const button of document.querySelectorAll('[data-mirror]')) button.onclick = mirror;
for (const button of document.querySelectorAll('[data-invert]')) button.onclick = invert;

// The two passages in Honesty / Luck, separated there by blank cards.
const automaticTexts = [
  'Puedes levantar el teléfono y hablar. La comunicación será presente pero fugaz. Temporal pero eterna. Tendrá el mismo delay que tuvo la primera llamada de tu padre y su padre. La comunicación pelea contra el tiempo.',
  'Tus palabras van a perder el sentido que alguna vez encontraron. ¿O será al revés? Lo importante es escucharte. La comunicación es fugaz. Lo que digas va a volver en forma de poema o de recuerdo, entre los reflejos infinitos de las conversaciones que repetimos. Hablame. Hablemos. Esto es comunicar. Soy el tiempo. Sos palabra. Levantá el teléfono. Quiero escucharte.'
].map(text => text.toLocaleUpperCase('es-AR'));

const mask = document.createElement('canvas');
const context = mask.getContext('2d');
const segmenter = new Intl.Segmenter('es', {granularity:'grapheme'});
const idleDelay = 8000;
const words = [];
const queue = [];
let speechSession = null;
let lastVoice = performance.now();
let now = performance.now();
let animationTime = 0;
const distortionPhase = Math.random() * 1000;
const randomToggle = byId('distortion-random');
const distortionSlider = byId('distortion');
const distortionValue = byId('distortion-value');

function distortionLevel() {
  if (!settings.randomDistortion) return settings.distortion / 100;
  const position = distortionPhase + animationTime / 1.55;
  const interval = Math.floor(position);
  const progress = position - interval;
  const ease = progress * progress * (3 - 2 * progress);
  function target(index) {
    if (index % 7 === 0) return .6;
    if (index % 7 === 4) return 1;
    const hash = Math.sin(index * 78.233) * 43758.5453;
    return .6 + .4 * (hash - Math.floor(hash));
  }
  const from = target(interval);
  return from + (target(interval + 1) - from) * ease;
}

function updateDistortionControl() {
  distortionSlider.disabled = settings.randomDistortion;
  randomToggle.setAttribute('aria-pressed', String(settings.randomDistortion));
  distortionValue.value = Math.round(distortionLevel() * 100) + '%';
}

randomToggle.onclick = () => {
  settings.randomDistortion = !settings.randomDistortion;
  updateDistortionControl();
  saveSettings();
};
let paused = false;
let testing = false;
let autoIndex = 0;
let travel = 0;
let lastMode;
let layout = null;
let metrics;
let fontRevision = 0;
document.fonts.load('16px "Press Start 2P"').then(() => { fontRevision++; }).catch(console.warn);

function geometry() {
  const width = fourOutputs.active ? panoramicSize.width : work.clientWidth || 1;
  const height = fourOutputs.active ? panoramicSize.height : work.clientHeight || 1;
  const size = height * settings.size / 100;
  const spacing = size * settings.spacing / 100;
  const typeface = typefaces[activeTypeface()];
  const font = `${typeface.style} ${size}px ${typeface.family}`;
  const key = [width, height, font, spacing, fontRevision].join(':');
  if (metrics?.key !== key) {
    const previousHeight = metrics?.height ?? height;
    context.font = font;
    context.letterSpacing = spacing + 'px';
    const bounds = context.measureText('Ág');
    const middle = (bounds.actualBoundingBoxAscent - bounds.actualBoundingBoxDescent) / 2;
    metrics = {key, width, height, size, font, spacing, middle, padding:size * .5 + 12};
    layout = null;
    for (const item of words) {
      item.x *= height / previousHeight;
      item.advance = context.measureText(item.text).width;
    }
  }
  return metrics;
}

function makeLayout(text, g) {
  const runs = [];
  let width = 0;
  // Measure the long line once and draw only the runs crossing the viewport.
  for (const word of text.trim().split(/\s+/u)) {
    if (!word) continue;
    const parts = word.length < 160 ? [word] : [];
    if (!parts.length) {
      let chunk = '';
      for (const {segment} of segmenter.segment(word)) {
        chunk += segment;
        if (chunk.length >= 96) { parts.push(chunk); chunk = ''; }
      }
      if (chunk) parts.push(chunk);
    }
    parts.forEach((part, index) => {
      const end = width + context.measureText(part).width;
      runs.push({text:part, start:width, end});
      width = end + (index === parts.length - 1 ? context.measureText(' ').width : 0);
    });
  }
  return {text, runs, width:runs.at(-1)?.end ?? 0, padding:g.padding};
}

const shuffleAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function drawRun(run, x, width, g) {
  const intensity = distortionLevel();
  if (settings.effect !== 'shuffle' || intensity === 0 || !width) {
    context.fillText(run.text, x, g.baseline);
    return;
  }
  const left = settings.direction === 'left';
  const edgeDistance = left ? g.width - x - width : x;
  const span = Math.min(g.width * .34, Math.max(g.size * .62, settings.speed * (.30 + intensity * .48)));
  const delay = Math.min(g.size * .4, g.width * .06);
  if (edgeDistance > span + delay) {
    context.fillText(run.text, x, g.baseline);
    return;
  }

  const key = g.key + ':' + width;
  if (run.shuffleKey !== key) {
    const glyphs = Array.from(segmenter.segment(run.text), ({segment}) => ({
      text:segment, width:context.measureText(segment).width
    }));
    const measured = glyphs.reduce((sum, glyph) => sum + glyph.width, 0);
    const scale = measured > 0 ? width / measured : 1;
    let offset = 0;
    for (const glyph of glyphs) {
      glyph.offset = offset;
      glyph.width *= scale;
      offset += glyph.width;
    }
    run.shuffleKey = key;
    run.glyphs = glyphs;
  }

  for (const [index, glyph] of run.glyphs.entries()) {
    const start = x + glyph.offset;
    if (start > g.width + g.padding || start + glyph.width < -g.padding) continue;
    const entered = left ? g.width - start : start + glyph.width;
    const phase = (entered - delay * (index % 4) / 3) / span;
    if (phase <= 0 || phase >= 1 || !glyph.width) {
      context.fillText(glyph.text, start, g.baseline);
      continue;
    }

    const rolls = 2 + Math.round(intensity * 4);
    const position = rolls * (1 - (1 - phase) ** 2);
    const slot = Math.floor(position);
    const fraction = position - slot;
    const direction = index % 2 === 0 ? 1 : -1;
    const symbol = step => {
      if (step === 0 || step >= rolls) return glyph.text;
      const seed = (glyph.text.codePointAt(0) + index * 11 + step * 7) % shuffleAlphabet.length;
      return shuffleAlphabet[seed];
    };

    context.save();
    context.beginPath();
    context.rect(start, g.baseline - g.size * 1.25, glyph.width, g.size * 1.65);
    context.clip();
    context.fillText(symbol(slot), start + direction * fraction * glyph.width, g.baseline);
    context.fillText(symbol(slot + 1), start + direction * (fraction - 1) * glyph.width, g.baseline);
    context.restore();
  }
}

function drawLine(mode, g, step) {
  const text = mode === 'auto' ? automaticTexts[autoIndex] : settings.written;
  if (layout?.text !== text) layout = makeLayout(text, g);
  const span = g.width + layout.width + 2 * layout.padding;
  travel += step;
  if (travel >= span) {
    travel -= span;
    if (mode === 'auto') {
      autoIndex = (autoIndex + 1) % automaticTexts.length;
      layout = makeLayout(automaticTexts[autoIndex], g);
    } else {
      travel %= span;
    }
  }
  const left = settings.direction === 'left';
  const x = left ? g.width + g.padding - travel : travel - layout.width - g.padding;
  const {runs} = layout;
  let lo = 0;
  let hi = runs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (x + runs[mid].end < -g.padding) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < runs.length && x + runs[i].start < g.width + g.padding; i++) {
    const run = runs[i];
    drawRun(run, x + run.start, run.end - run.start, g);
  }
}

function drawEcho(item, g, age) {
  const fade = 1 - age / 4;
  const scale = 1 - .75 * (1 - fade);
  if (settings.brightness === 0 || fade <= 0) return;
  context.save();
  context.globalAlpha = settings.brightness / 100 * fade ** 1.5;
  context.translate(item.x + item.advance / 2, g.baseline - g.middle);
  context.scale(scale, scale);
  if (distortionLevel() > 0) {
    const block = Math.max(4, g.size / 10);
    const cutoff = (1 - fade) * .85;
    context.beginPath();
    for (let row = 0; row < Math.ceil(1.2 * g.size / block); row++) {
      for (let x = -item.advance / 2 - block, col = 0; x <= item.advance / 2 + block; x += block, col++) {
        const bits = Math.imul(col + item.seed, 1597334677) ^ Math.imul(row + 1, 3812015801);
        if (((bits ^ (bits >>> 16)) >>> 0) / 4294967296 >= cutoff) {
          context.rect(x, -.6 * g.size + row * block, block, block);
        }
      }
    }
    context.clip();
  }
  context.fillText(item.text, -item.advance / 2, g.middle);
  context.restore();
}

let wordSequence = 0;
function drawDictation(g, step) {
  const left = settings.direction === 'left';
  const gap = Math.max(18, g.size * .38);
  for (const item of words) item.x += left ? -step : step;
  const last = words.at(-1);
  if (!paused && queue.length && (!last || (left ? last.x + last.advance <= g.width - gap : last.x >= gap))) {
    const text = queue.shift();
    const advance = context.measureText(text).width;
    const x = left ? g.width + g.padding : -advance - g.padding;
    words.push({text, advance, x, retired:null, seed:++wordSequence});
  }

  const current = words.filter(item => item.retired === null);
  for (const item of current.slice(0, Math.max(0, current.length - settings.visible))) {
    item.retired = animationTime;
  }
  const outgoing = words.filter(item => item.retired !== null);
  const expired = new Set(outgoing.slice(0, Math.max(0, outgoing.length - settings.history)));
  for (let i = words.length - 1; i >= 0; i--) {
    const item = words[i];
    const pastEdge = left ? item.x + item.advance < -g.padding : item.x > g.width + g.padding;
    if (pastEdge || expired.has(item) || (item.retired !== null && animationTime - item.retired >= 4)) words.splice(i, 1);
  }
  for (const item of words) {
    if (item.retired === null) drawRun(item, item.x, item.advance, g);
    else drawEcho(item, g, animationTime - item.retired);
  }
}

function sourceMode() {
  if (testing || settings.source === 'auto') return 'auto';
  if (settings.source !== 'mic') return 'written';
  return speechSession?.speaking || queue.length || now - lastVoice < idleDelay ? 'mic' : 'auto';
}

function paint(time) {
  const elapsed = Math.max(0, Math.min(.08, (time - now) / 1000));
  now = time;
  const step = paused ? 0 : elapsed * settings.speed;
  if (!paused) animationTime += elapsed;
  if (settings.randomDistortion) {
    const value = Math.round(distortionLevel() * 100) + '%';
    if (distortionValue.value !== value) distortionValue.value = value;
  }
  const g = geometry();
  const pixelRatio = Math.min(devicePixelRatio || 1, 2, 2560 / Math.max(g.width, g.height));
  const width = Math.max(1, Math.round(g.width * pixelRatio));
  const height = Math.max(1, Math.round(g.height * pixelRatio));
  if (mask.width !== width || mask.height !== height) {
    mask.width = width;
    mask.height = height;
  }
  context.setTransform(width / g.width, 0, 0, height / g.height, 0, 0);
  context.clearRect(0, 0, g.width, g.height);
  context.fillStyle = '#fff';
  context.font = g.font;
  context.letterSpacing = g.spacing + 'px';
  context.direction = 'ltr';
  g.baseline = g.height * settings.height / 100 + g.middle;

  const mode = sourceMode();
  if (mode !== lastMode) {
    if (lastMode === 'mic') words.length = 0;
    if (mode === 'auto') autoIndex = 0;
    travel = 0;
    lastMode = mode;
  }
  if (mode === 'mic') drawDictation(g, step);
  else drawLine(mode, g, step);
}

function setPaused(value) {
  paused = value;
  const play = byId('play');
  play.setAttribute('aria-pressed', String(paused));
  play.textContent = paused ? 'Reproducir' : 'Pausar';
}
byId('play').onclick = () => setPaused(!paused);

function setTest(value) {
  testing = value;
  byId('idle-test').setAttribute('aria-pressed', String(value));
  byId('idle-test').textContent = value ? 'Detener prueba' : 'Probar texto';
  lastMode = undefined;
  if (value) setPaused(false);
}
byId('idle-test').onclick = () => setTest(!testing);
byId('written').oninput = event => {
  settings.written = event.target.value;
  if (settings.source === 'written' && !testing) travel = 0;
  saveSettings();
};

for (const [key, [, suffix]] of Object.entries(ranges)) {
  const input = byId(key);
  const output = byId(key + '-value');
  output.value = settings[key] + suffix;
  input.oninput = () => {
    settings[key] = Number(input.value);
    output.value = settings[key] + suffix;
    saveSettings();
  };
}
updateDistortionControl();
for (const key of ['direction','effect']) {
  byId(key).onchange = event => {
    settings[key] = event.target.value;
    typefaceSelect.value = activeTypeface();
    if (key === 'direction') {
      travel = 0;
      for (const item of words) item.x = (metrics?.width ?? work.clientWidth) - item.x - item.advance;
    }
    saveSettings();
  };
}

const SpeechRecognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
const microphone = byId('microphone');
function describeMicrophone(active, text) {
  microphone.setAttribute('aria-pressed', String(active));
  microphone.textContent = active ? 'Apagar micrófono' : 'Activar micrófono';
  byId('voice-status').textContent = text;
}

function selectSource(value) {
  settings.source = value;
  byId('source').value = value;
  setTest(false);
  saveSettings();
}

function markVoice() {
  lastVoice = performance.now();
  if (testing) setTest(false);
}

function stopMicrophone(message = 'Micrófono apagado') {
  const session = speechSession;
  speechSession = null;
  if (session) {
    clearTimeout(session.restart);
    if (session.running) session.recognition.abort();
  }
  lastVoice = -Infinity;
  queue.length = 0;
  words.length = 0;
  describeMicrophone(false, message);
}

function startMicrophone() {
  if (!SpeechRecognition || speechSession) return;
  selectSource('mic');
  lastVoice = performance.now();
  const recognition = new SpeechRecognition();
  recognition.lang = 'es-AR';
  recognition.continuous = true;
  recognition.interimResults = false;
  const session = {recognition, running:false, speaking:false, displayed:0};
  speechSession = session;

  function listen() {
    if (speechSession !== session) return;
    try {
      session.displayed = 0;
      recognition.start();
      session.running = true;
    } catch (error) {
      stopMicrophone('No se pudo iniciar el reconocimiento.');
      console.error(error);
    }
  }
  function endSpeech() {
    if (speechSession !== session || !session.speaking) return;
    session.speaking = false;
    markVoice();
  }
  recognition.onstart = () => {
    if (speechSession === session) describeMicrophone(true, 'Escuchando · español de Argentina');
  };
  recognition.onspeechstart = () => {
    if (speechSession !== session) return;
    session.speaking = true;
    markVoice();
  };
  recognition.onspeechend = endSpeech;
  recognition.onresult = event => {
    if (speechSession !== session) return;
    for (let i = Math.max(event.resultIndex, session.displayed); i < event.results.length; i++) {
      if (!event.results[i].isFinal) break;
      const transcript = event.results[i][0].transcript.normalize('NFC').trim();
      if (transcript) {
        for (const word of transcript.split(/\s+/u)) queue.push(word.toLocaleUpperCase('es-AR'));
        markVoice();
      }
      session.displayed = i + 1;
    }
  };
  recognition.onerror = event => {
    if (speechSession !== session || event.error === 'no-speech') return;
    const messages = {
      'not-allowed':'El navegador denegó el permiso del micrófono.',
      'service-not-allowed':'El navegador bloqueó el reconocimiento de voz.',
      'audio-capture':'Revisá el micrófono elegido en Sonido → Entrada.',
      'network':'El navegador no pudo conectarse al reconocimiento de voz.'
    };
    stopMicrophone(messages[event.error] ?? `Reconocimiento de voz: ${event.error}`);
  };
  recognition.onend = () => {
    endSpeech();
    session.running = false;
    if (speechSession === session) session.restart = setTimeout(listen, 350);
  };
  describeMicrophone(true, 'Abriendo micrófono…');
  listen();
}

microphone.disabled = !SpeechRecognition;
describeMicrophone(false, SpeechRecognition ? '' : 'Usá Chrome para el reconocimiento de voz.');
microphone.onclick = () => speechSession ? stopMicrophone() : startMicrophone();
byId('source').onchange = event => {
  const value = event.target.value;
  if (value === 'mic') startMicrophone();
  else if (speechSession) stopMicrophone('');
  selectSource(value);
};
window.addEventListener('pagehide', () => { if (speechSession) stopMicrophone(); });

async function enterFullscreen(editing) {
  if (editing && fourOutputs.active) {
    byId('wall-message').textContent = 'Usá Mapping en cada ventana de salida para calibrarla.';
    return;
  }
  if (!isFullscreen()) {
    try { await work.requestFullscreen(); }
    catch { work.classList.add('clean-view'); }
  }
  if (editing || !mapper.active) mapper.show(true);
  mapper.show(editing);
  projectionView.focus({preventScroll:true});
}
function closeMapping() {
  mapper.close();
  work.classList.remove('clean-view');
}
async function exitFullscreen() {
  if (document.fullscreenElement === work) {
    try { await document.exitFullscreen(); }
    catch { return; }
  }
  closeMapping();
}
document.addEventListener('fullscreenchange', () => {
  if (!isFullscreen()) closeMapping();
  else mapper.resize();
});
new ResizeObserver(mapper.resize).observe(work);

byId('fullscreen').onclick = () => enterFullscreen(false);
byId('mapping').onclick = () => enterFullscreen(true);
byId('mapHide').onclick = () => { mapper.show(false); projectionView.focus(); };
byId('mapExit').onclick = exitFullscreen;
window.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (key === 'escape' && isFullscreen()) { exitFullscreen(); return; }
  if (event.target.matches('input, textarea, select, [contenteditable]') || mapper.nudge(event) || event.repeat) return;
  if (key === 'm') {
    event.preventDefault();
    if (isFullscreen()) mapper.show(!mapper.editing);
    else enterFullscreen(true);
  }
  if (key === 'f') isFullscreen() ? exitFullscreen() : enterFullscreen(false);
  if (key === 'v' && !microphone.disabled) microphone.click();
  if (key === 'e') mirror();
  if (key === 'i') invert();
  if (event.code === 'Space' && !event.target.matches('button, a')) {
    event.preventDefault();
    setPaused(!paused);
  }
});

// archive by Tibbrs (Lauritz Baier), CC0 — https://cables.gl/p/CZ1NQQ.
function loadPatch() {
  const graph = JSON.parse(byId('archive-patch').textContent);
  const node = id => graph.ops.find(op => op.id === id);
  const fontFile = node('fgyloho1d').portsIn.find(port => port.name === 'file').value;
  const font = new FontFace('Scroll Plex', `url(${fontFile})`, {weight:'700', style:'italic'});
  font.load().then(face => {
    document.fonts.add(face);
    fontRevision++;
  }).catch(console.warn);

  // Supply the moving mask where the source patch blended its text framebuffer.
  const textureOutput = node('e3b01rn57').portsOut.find(port => port.name === 'texture');
  textureOutput.links = textureOutput.links.filter(link => link.objIn !== '6s6rf78sy');
  node('fxen2ulod').portsOut = [];
  node('w4nzsawwu').portsIn.find(port => port.name === 'Focus canvas').value = 0;

  const patch = new CABLES.Patch({
    patch:graph,
    containerElement:byId('canvascontainer'),
    glCanvasId:'glcanvas',
    glCanvasResizeToWindow:false,
    doRequestAnimation:false,
    canvas:{powerPreference:'high-performance', alpha:true, premultipliedAlpha:true, preserveDrawingBuffer:true},
    onFinishedLoading:() => { if (statusLabel.textContent !== storageError) statusLabel.textContent = ''; },
    onError:(initiator, ...args) => {
      statusLabel.textContent = 'Error al ejecutar el patch de Cables.';
      console.error(initiator, ...args);
    }
  });
  CABLES.patch = patch;
  const port = (id, name) => patch.getOpById(id).getPort(name);
  const image = port('6s6rf78sy', 'Image');
  const blend = port('6s6rf78sy', 'render');
  const blendFrame = blend.onTriggered;
  const feedback = port('hd5td0bqz', 'Feedback');
  const edges = port('eytr7357u', 'Amount');
  const noise = port('q7bgjdedw', 'Amount');
  const resolution = port('gby5valbw', 'value');
  let texture;
  let lastAmount = -1;
  let lastFine = false;
  let cablesSize;

  blend.onTriggered = function (...args) {
    if (distortionLevel() > 0 && (settings.effect === 'cables' || settings.effect === 'cables-fine')) {
      // Canvas rows start at the top. The Cables blend expects a framebuffer texture.
      texture ??= new CGL.Texture(patch.cgl, {name:'Text Scroll Distort', flip:false});
      texture.unpackAlpha = false;
      texture.initTexture(mask, CGL.Texture.FILTER_LINEAR);
      image.set(texture);
    }
    blendFrame.apply(this, args);
  };

  function frame(time) {
    paint(time);
    const fine = settings.effect === 'cables-fine';
    const distortion = distortionLevel();
    const amount = (fine || settings.effect === 'cables') ? distortion : 0;
    const amountChanged = amount !== lastAmount || fine !== lastFine;
    if (amountChanged) {
      feedback.set(amount);
      edges.set(amount);
      noise.set(.01 * amount);
      resolution.set(fine ? 704 : 164 + 4 * Math.round(119 * (1 - amount) ** 2));
      lastAmount = amount;
      lastFine = fine;
    }
    const size = fourOutputs.active ? [mask.width, mask.height] : [work.clientWidth, work.clientHeight];
    const sizeChanged = size.join(':') !== cablesSize;
    if (amount > 0) {
      if (sizeChanged) {
        patch.cgl.setSize(...size);
        cablesSize = size.join(':');
      }
      if (!paused || amountChanged || sizeChanged) patch.renderloop.renderFrame(time);
    }
    const effect = ['glitch','wave','pixel','data','cables-fine'].indexOf(settings.effect) + 1;
    renderProjection(amount > 0 ? canvas : mask, colors.background, colors.ink, settings.mirrored,
      mask.width, mask.height, effect, distortion, animationTime, settings.direction === 'left' ? -1 : 1,
      fine && amount > 0 ? mask : null);
    fourOutputs.publish(projectionView);
  }
  fourOutputs.start(frame);
}

try { loadPatch(); }
catch (error) {
  statusLabel.textContent = 'No se pudo iniciar el patch original. Revisá si WebGL está habilitado.';
  console.error(error);
}
