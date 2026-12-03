'use strict';

// Projection geometry and controls adapted from Honesty / Luck · Micrófono.
const projectionPointLimit = 24;
const projectionClamp = (value) => Math.max(0, Math.min(1, value));

function projectiveProjection(corners) {
  const [a, b, c, d] = corners;
  const rx = b.x - c.x, sx = d.x - c.x, tx = a.x - b.x + c.x - d.x;
  const ry = b.y - c.y, sy = d.y - c.y, ty = a.y - b.y + c.y - d.y;
  const determinant = rx * sy - sx * ry;
  if (Math.abs(determinant) < 1e-7) return null;
  const g = (tx * sy - sx * ty) / determinant;
  const h = (rx * ty - tx * ry) / determinant;
  if (Math.min(1 + g, 1 + h, 1 + g + h) < .025) return null;
  return (u, v) => {
    const w = 1 + g * u + h * v;
    return {
      x: (a.x + (b.x * (1 + g) - a.x) * u + (d.x * (1 + h) - a.x) * v) / w,
      y: (a.y + (b.y * (1 + g) - a.y) * u + (d.y * (1 + h) - a.y) * v) / w
    };
  };
}

function projectionMesh(corners, controls) {
  const project = projectiveProjection(corners);
  if (!project) return null;
  const edgeWeight = (u, v) => 16 * u * (1 - u) * v * (1 - v);
  const offsets = controls.map((point) => {
    const base = project(point.u, point.v);
    const edge = edgeWeight(point.u, point.v);
    return {...point, dx: (point.x - base.x) / edge, dy: (point.y - base.y) / edge};
  });
  const map = (u, v) => {
    const base = project(u, v);
    const edge = edgeWeight(u, v);
    let weight = 1, x = 0, y = 0;
    for (const point of offsets) {
      const distance = (u - point.u) ** 2 + (v - point.v) ** 2;
      if (distance < 1e-12) return {x: point.x, y: point.y};
      const influence = .035 / distance ** 1.5;
      weight += influence;
      x += point.dx * influence;
      y += point.dy * influence;
    }
    return {x: base.x + edge * x / weight, y: base.y + edge * y / weight};
  };
  const cuts = (key) => {
    const values = [...Array.from({length: 25}, (_, i) => i / 24), ...controls.map((p) => p[key])];
    return values.sort((a,b) => a-b).filter((value, i) => i === 0 || value - values[i-1] > 1e-6);
  };
  const us = cuts('u'), vs = cuts('v');
  const grid = vs.map((v) => us.map((u) => ({u, v, ...map(u, v)})));
  const triangles = [];
  const cross = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  for (let y = 1; y < vs.length; y++) for (let x = 1; x < us.length; x++) {
    const a = grid[y-1][x-1], b = grid[y-1][x], c = grid[y][x], d = grid[y][x-1];
    if (cross(a,b,c) <= 1e-12 || cross(a,c,d) <= 1e-12) return null;
    triangles.push([a,b,c],[a,c,d]);
  }
  const vertices = new Float32Array(triangles.length * 12);
  let i = 0;
  for (const triangle of triangles) for (const point of triangle) {
    vertices[i++] = 2 * point.x - 1;
    vertices[i++] = 1 - 2 * point.y;
    vertices[i++] = point.u;
    vertices[i++] = 1 - point.v;
  }
  return {vertices, triangles, map};
}

function projectionSourcePoint(mesh, x, y) {
  for (const [a,b,c] of mesh.triangles) {
    const dx = x - a.x, dy = y - a.y;
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    const determinant = bx * cy - cx * by;
    const s = (dx * cy - cx * dy) / determinant;
    const t = (bx * dy - dx * by) / determinant;
    if (s >= -1e-6 && t >= -1e-6 && s+t <= 1.000001) {
      return {u: a.u + s*(b.u-a.u) + t*(c.u-a.u), v: a.v + s*(b.v-a.v) + t*(c.v-a.v)};
    }
  }
  return null;
}


function createProjectionMapper(stage, storageKey) {
  const panel = byId('mapPanel');
  const overlay = byId('mapOverlay');
  const grid = byId('mapGrid');
  const pins = byId('mapPins');
  const guides = byId('mapGuides');
  const add = byId('mapAdd');
  const remove = byId('mapRemove');
  const notice = byId('mapStatus');
  const canvasContext = grid.getContext('2d');
  const placementInputs = {scale: byId('mapScale'), x: byId('mapX'), y: byId('mapY')};
  const defaultPlacement = {scale: 100, x: 0, y: 0};
  let placement = {...defaultPlacement};
  let active = false;
  let editing = false;
  let adding = false;
  let selected = -1;
  let corners;
  let points = [];
  let mesh;

  const normalized = value => Number.isFinite(value) && value >= 0 && value <= 1;
  const interior = point => Math.min(point.u, point.v, 1 - point.u, 1 - point.v) > .035;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const positionOK = p => p && normalized(p.x) && normalized(p.y);
    if (Array.isArray(saved?.corners) && saved.corners.length === 4 &&
        saved.corners.every(positionOK) && Array.isArray(saved.points) &&
        saved.points.length <= projectionPointLimit &&
        saved.points.every(p => positionOK(p) && interior(p))) {
      const restored = projectionMesh(saved.corners, saved.points);
      if (restored) {
        ({corners, points} = saved);
        mesh = restored;
        for (const [key, input] of Object.entries(placementInputs)) {
          const value = saved.placement?.[key];
          if (Number.isFinite(value) && value >= Number(input.min) && value <= Number(input.max)) {
            placement[key] = value;
          }
        }
      }
    }
  } catch { /* The browser may limit storage for local files. */ }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify({corners, points, placement})); }
    catch { /* The current calibration is still usable for this session. */ }
  }

  function syncPlacement() {
    for (const [key, input] of Object.entries(placementInputs)) {
      input.value = placement[key];
      const prefix = key !== 'scale' && placement[key] > 0 ? '+' : '';
      byId(input.id + 'Value').value = prefix + placement[key] + '%';
    }
  }

  for (const [key, input] of Object.entries(placementInputs)) {
    input.oninput = () => {
      placement[key] = Number(input.value);
      syncPlacement();
      drawGuides();
      save();
    };
  }
  syncPlacement();

  function toProjection(x, y) {
    const scale = placement.scale / 100;
    return {
      x: .5 + (x - .5) * scale + placement.x / 100,
      y: .5 + (y - .5) * scale + placement.y / 100
    };
  }

  function fromProjection(x, y) {
    const scale = placement.scale / 100;
    return {
      x: .5 + (x - .5 - placement.x / 100) / scale,
      y: .5 + (y - .5 - placement.y / 100) / scale
    };
  }

  function fit() {
    const {width, height} = stage.getBoundingClientRect();
    if (!width || !height) return;
    const x = 0, y = 0;
    corners = [{x,y}, {x:1-x,y}, {x:1-x,y:1-y}, {x,y:1-y}];
    points = [];
    mesh = projectionMesh(corners, points);
  }

  function refresh() {
    panel.hidden = !editing;
    overlay.hidden = !editing || !guides.checked;
    stage.classList.toggle('editing', editing);
    overlay.classList.toggle('adding', adding && !overlay.hidden);
    add.setAttribute('aria-pressed', String(adding));
    add.disabled = points.length >= projectionPointLimit;
    remove.disabled = selected < 4;
    notice.textContent = adding ? 'Elegí un lugar dentro de la malla.' : 'Arrastrá las esquinas o los puntos de la malla.';
  }

  function drawGuides() {
    if (overlay.hidden || !mesh) return;
    const {width, height} = stage.getBoundingClientRect();
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(width * density);
    const h = Math.round(height * density);
    if (grid.width !== w) grid.width = w;
    if (grid.height !== h) grid.height = h;
    canvasContext.setTransform(density, 0, 0, density, 0, 0);
    canvasContext.clearRect(0, 0, width, height);
    for (let i = 0; i <= 8; i++) {
      const line = i / 8;
      for (const vertical of [true, false]) {
        canvasContext.beginPath();
        for (let j = 0; j <= 48; j++) {
          const t = j / 48;
          const point = mesh.map(vertical ? line : t, vertical ? t : line);
          const p = toProjection(point.x, point.y);
          if (j) canvasContext.lineTo(p.x * width, p.y * height);
          else canvasContext.moveTo(p.x * width, p.y * height);
        }
        canvasContext.lineWidth = i === 0 || i === 8 ? 1.7 : 1;
        canvasContext.strokeStyle = i === 0 || i === 8 ? '#ffe4bbee' : '#fff5d980';
        canvasContext.stroke();
      }
    }
    [...corners, ...points].forEach((point, index) => {
      const pin = pins.children[index];
      if (!pin) return;
      const projected = toProjection(point.x, point.y);
      pin.style.left = 'clamp(14px,' + projected.x * 100 + '%,calc(100% - 14px))';
      pin.style.top = 'clamp(14px,' + projected.y * 100 + '%,calc(100% - 14px))';
      pin.setAttribute('aria-pressed', String(index === selected));
    });
  }

  function setGeometry(nextCorners, nextPoints) {
    const result = projectionMesh(nextCorners, nextPoints);
    if (!result) return false;
    corners = nextCorners;
    points = nextPoints;
    mesh = result;
    drawGuides();
    return true;
  }

  function movePin(index, x, y) {
    const nextCorners = corners.map(point => ({...point}));
    const nextPoints = points.map(point => ({...point}));
    const point = index < 4 ? nextCorners[index] : nextPoints[index - 4];
    Object.assign(point, {x: projectionClamp(x), y: projectionClamp(y)});
    if (index < 4 && points.length) {
      const before = projectiveProjection(corners);
      const after = projectiveProjection(nextCorners);
      if (!after) return false;
      for (const pin of nextPoints) {
        const original = before(pin.u, pin.v);
        const moved = after(pin.u, pin.v);
        pin.x = projectionClamp(pin.x + moved.x - original.x);
        pin.y = projectionClamp(pin.y + moved.y - original.y);
      }
    }
    return setGeometry(nextCorners, nextPoints);
  }

  function mountPins() {
    pins.replaceChildren();
    if (!corners) return;
    const labels = ['superior izquierda', 'superior derecha', 'inferior derecha', 'inferior izquierda'];
    [...corners, ...points].forEach((_, index) => {
      const pin = document.createElement('button');
      const corner = index < 4;
      const point = () => corner ? corners[index] : points[index - 4];
      pin.type = 'button';
      pin.className = corner ? 'map-pin' : 'map-pin mesh-pin';
      pin.textContent = corner ? String(index + 1) : '';
      pin.setAttribute('aria-label', corner ? 'Esquina ' + labels[index] : 'Punto de malla ' + (index - 3));
      let drag;
      pin.onfocus = () => {
        selected = index;
        refresh();
        drawGuides();
      };
      pin.onpointerdown = event => {
        if (event.button !== 0 || drag) return;
        pin.focus();
        drag = {id: event.pointerId, x: event.clientX, y: event.clientY, start: {...point()}};
        if (event.isTrusted) pin.setPointerCapture(event.pointerId);
      };
      pin.onpointermove = event => {
        if (event.pointerId !== drag?.id) return;
        const {width, height} = stage.getBoundingClientRect();
        const scale = placement.scale / 100;
        movePin(index, drag.start.x + (event.clientX - drag.x) / (width * scale),
          drag.start.y + (event.clientY - drag.y) / (height * scale));
      };
      function finishDrag() {
        if (!drag) return;
        drag = undefined;
        save();
      }
      pin.onpointerup = pin.onpointercancel = pin.onlostpointercapture = finishDrag;
      pins.append(pin);
    });
    drawGuides();
  }

  function nudge(event) {
    if (!editing || overlay.hidden || selected < 0 ||
        event.target?.closest?.('input, select, textarea, [contenteditable]')) return false;
    const delta = {ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1]}[event.key];
    if (!delta) return false;
    event.preventDefault();
    const {width, height} = stage.getBoundingClientRect();
    const scale = placement.scale / 100;
    const step = event.shiftKey ? 10 : 1;
    const {x, y} = selected < 4 ? corners[selected] : points[selected - 4];
    if (movePin(selected, x + step * delta[0] / (width * scale),
      y + step * delta[1] / (height * scale))) save();
    return true;
  }

  function show(showControls) {
    if (showControls && !active) {
      active = true;
      if (!mesh) fit();
      mountPins();
    }
    editing = showControls;
    adding = false;
    refresh();
    drawGuides();
  }

  guides.onchange = () => { adding = false; refresh(); drawGuides(); };
  add.onclick = () => {
    adding = !adding;
    guides.checked = true;
    refresh();
    drawGuides();
  };
  remove.onclick = () => {
    if (selected < 4 || !setGeometry(corners, points.filter((_, index) => index !== selected - 4))) return;
    selected = -1;
    save();
    mountPins();
    refresh();
  };
  byId('mapReset').onclick = () => {
    placement = {...defaultPlacement};
    syncPlacement();
    fit();
    selected = -1;
    adding = false;
    save();
    mountPins();
    refresh();
  };
  overlay.onpointerdown = event => {
    if (!adding || !mesh || event.button !== 0 || event.target.closest('button')) return;
    const rect = stage.getBoundingClientRect();
    const {x, y} = fromProjection((event.clientX - rect.left) / rect.width,
      (event.clientY - rect.top) / rect.height);
    const point = projectionSourcePoint(mesh, x, y);
    if (!point || !interior(point) || points.some(p => Math.hypot(p.u - point.u, p.v - point.v) < .045)) {
      notice.textContent = 'Elegí un lugar interior, separado de los otros puntos.';
      return;
    }
    if (setGeometry(corners, [...points, {...point, x, y}])) {
      selected = points.length + 3;
      adding = false;
      save();
      mountPins();
      refresh();
      pins.children[selected]?.focus();
    }
  };
  return {
    get active() { return active; },
    get editing() { return editing; },
    get mesh() { return mesh; },
    get placement() { return placement; },
    show,
    nudge,
    close() { active = false; selected = -1; show(false); },
    resize: drawGuides,
    inputPoint(x, y) {
      if (!active || !mesh) return {u:x, v:y};
      const p = fromProjection(x, y);
      return projectionSourcePoint(mesh, p.x, p.y);
    }
  };
}

function createProjectionRenderer(output, mapper, colorSource = false) {
 let gl, program, buffer, texture, position, uv, placement, backgroundColor, textColor, mirror, visual, dimensions, glyphs, letterTexture, previousMesh;
 function init() {
  gl = output.getContext('webgl', {alpha:false, antialias:true});
  if (!gl) throw new Error('Mapping requiere WebGL.');

  function shader(type, source) {
    const result = gl.createShader(type);
    gl.shaderSource(result, source);
    gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(result));
    return result;
  }

  const vertex = shader(gl.VERTEX_SHADER, `
    attribute vec2 position;
    attribute vec2 uv;
    uniform vec3 placement;
    varying highp vec2 texCoord;
    void main() {
      texCoord = uv;
      vec2 offset = 2. * vec2(placement.y, -placement.z);
      gl_Position = vec4(position * placement.x + offset, 0., 1.);
    }
  `);
  const fragment = shader(gl.FRAGMENT_SHADER, `
    precision highp float;
    varying highp vec2 texCoord;
    uniform sampler2D image;
    uniform vec3 backgroundColor;
    uniform vec3 textColor;
    uniform bool mirrored;
    uniform vec4 visual;
    uniform vec2 dimensions;
    uniform sampler2D glyphs;
    uniform sampler2D letterMask;
    float sampleMask(vec2 p) {
      if (any(lessThan(p, vec2(0.))) || any(greaterThan(p, vec2(1.)))) return 0.;
      return dot(texture2D(image, p).rgb, vec3(.2126, .7152, .0722));
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    float fieldNoise(vec2 p) {
      vec2 cell = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(mix(hash(cell), hash(cell + vec2(1.,0.)), f.x),
                 mix(hash(cell + vec2(0.,1.)), hash(cell + vec2(1.,1.)), f.x), f.y);
    }
    float dataPoetry(vec2 p, float base, float amount, float time, float direction) {
      float tileSize = max(6., dimensions.y * mix(.011, .020, amount));
      vec2 tile = tileSize / dimensions;
      vec2 cell = floor(p / tile), local = fract(p / tile);
      vec2 center = (cell + .5) * tile;
      vec2 screen = vec2(p.x * dimensions.x / dimensions.y, p.y);
      vec2 drift = vec2(direction * time * .28, -time * .19);
      float field = .74 * fieldNoise(screen * 4.4 + drift) +
                    .26 * fieldNoise(screen * 10.7 - drift * 1.35 + 6.);
      float zone = smoothstep(.36, .69, field) * amount;
      float grain = hash(cell + floor(time * 7.) * .73);
      float band = sin(cell.y * .29 + cell.x * .07 + time * 2.);
      vec2 offset = vec2(direction * tile.x * (1. + 13. * zone * grain), tile.y * band * 4.2 * zone);
      float trace = max(sampleMask(center + offset),
                        .78 * sampleMask(center + offset * 1.7 + vec2(0., 2. * tile.y)));
      float glyph = floor(hash(cell + floor(time * 4.) * .5) * 8.);
      float symbol = texture2D(glyphs, vec2((glyph + .07 + local.x * .86) / 8., local.y)).r;
      vec2 blockTile = tile * mix(2., 3.5, step(.60, field));
      vec2 block = (floor(p / blockTile) + .5) * blockTile;
      float blockSeed = hash(floor(p / blockTile) + floor(time * 4.) * .21);
      float blockMask = max(sampleMask(block), .72 * sampleMask(block + offset * .86));
      float silhouette = max(base, max(trace, blockMask));
      float fragments = max(trace * symbol * (.63 + .37 * grain),
                            blockMask * (.18 + .52 * blockSeed) * step(.32, blockSeed));
      float cut = max(symbol * (.5 + .5 * grain), step(.48, grain) * .74);
      float treated = max(base * (1. - cut),
                          fragments * (1. - base * symbol * .9));
      return mix(base, max(treated, silhouette * .10), zone);
    }
    float letterAt(vec2 p) {
      if (any(lessThan(p, vec2(0.))) || any(greaterThan(p, vec2(1.)))) return 0.;
      return texture2D(letterMask, p).a;
    }
    float cablesFine(vec2 p, float amount, float time, float direction) {
      // Size the grid against the image height so changing the window width
      // does not change the texture or restart it at a monitor boundary.
      vec2 tile = max(1., dimensions.y * .0045) / dimensions;
      vec2 cell = floor(p / tile);
      vec2 center = (cell + .5) * tile;
      vec2 across = vec2(tile.x, 0.);
      vec2 up = vec2(0., tile.y);
      float letter = letterAt(center);
      float spread = max(max(letterAt(center + across * 2.), letterAt(center - across * 2.)),
                         max(letterAt(center + up * 2.), letterAt(center - up * 2.)));
      float inner = min(min(letterAt(center + across), letterAt(center - across)),
                        min(letterAt(center + up), letterAt(center - up)));
      float core = smoothstep(.28, .82, min(letter, inner));
      float rim = smoothstep(.07, .71, max(spread, letter)) * (1. - core);

      float row = floor(cell.y / 2.);
      float grain = hash(cell + floor(time * 13.) * .71);
      float scan = hash(vec2(row, floor(time * 8.)));
      float displaced = (scan - .34) * step(.54, scan) * 15. * direction;
      vec2 drift = tile * vec2(displaced, (grain - .5) * 5.);
      float field = sampleMask(center);
      float fragments = sampleMask(center + drift);
      float signal = max(field, fragments * .82);
      float bits = smoothstep(.46, .59, signal + (grain - .5) * .54);
      float scanline = step(.76, scan) * step(.48, hash(vec2(floor(cell.x / 4.), row)));
      float noise = signal * max(bits, .38 + .48 * scanline);
      float outside = max(rim * (.46 + .48 * grain), noise) * (1. - core);
      return mix(letterAt(p), outside, amount);
    }
    void main() {
      vec2 samplePoint = vec2(mirrored ? 1. - texCoord.x : texCoord.x, texCoord.y);
      if (${colorSource ? 'true' : 'false'}) {
        gl_FragColor = texture2D(image, samplePoint);
        return;
      }
      float effect = visual.x, amount = visual.y, time = visual.z, direction = visual.w;
      float mask = sampleMask(samplePoint);
      if (amount > 0. && effect == 1.) {
        float stripe = floor(samplePoint.y * 58.);
        float drift = hash(vec2(stripe, floor(time * 13.)));
        float offset = (drift - .5) * .23 * amount * step(.62, drift);
        mask = sampleMask(samplePoint + vec2(offset, 0.));
      } else if (amount > 0. && effect == 2.) {
        vec2 drift = vec2(sin(samplePoint.y * 19. + time * 3.1) * .043,
                          sin(samplePoint.x * 14. - time * 2.2) * .064);
        mask = sampleMask(samplePoint + drift * amount);
      } else if (amount > 0. && effect == 3.) {
        vec2 block = max(2., dimensions.y * mix(.004, .025, amount)) / dimensions;
        vec2 cell = floor(samplePoint / block);
        vec2 snapped = (cell + .5) * block;
        float seed = hash(cell + floor(time * 10.) * .31);
        float trail = sampleMask(snapped + vec2(direction * block.x * (2. + seed * 10.), 0.));
        mask = max(mask * (1. - amount * .33), trail * step(.44, seed) * amount * .66);
      } else if (amount > 0. && effect == 4.) {
        mask = dataPoetry(samplePoint, mask, amount, time, direction);
      } else if (amount > 0. && effect == 5.) {
        mask = cablesFine(samplePoint, amount, time, direction);
      }
      gl_FragColor = vec4(mix(backgroundColor, textColor, mask), 1.);
    }
  `);
  program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  position = gl.getAttribLocation(program, 'position');
  uv = gl.getAttribLocation(program, 'uv');
  placement = gl.getUniformLocation(program, 'placement');
  backgroundColor = gl.getUniformLocation(program, 'backgroundColor');
  textColor = gl.getUniformLocation(program, 'textColor');
  mirror = gl.getUniformLocation(program, 'mirrored');
  buffer = gl.createBuffer();
  texture = makeTexture();
  visual = gl.getUniformLocation(program, 'visual');
  dimensions = gl.getUniformLocation(program, 'dimensions');
  glyphs = gl.getUniformLocation(program, 'glyphs');
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.useProgram(program);
  const atlas = document.createElement('canvas');
  atlas.width = 256;
  atlas.height = 32;
  const brush = atlas.getContext('2d', {alpha:false});
  brush.fillStyle = '#000';
  brush.fillRect(0, 0, atlas.width, atlas.height);
  brush.font = 'bold 23px monospace';
  brush.fillStyle = '#fff';
  brush.textAlign = 'center';
  brush.textBaseline = 'middle';
  Array.from('+×·01AEO').forEach((symbol, index) => brush.fillText(symbol, index * 32 + 16, 16));
  gl.activeTexture(gl.TEXTURE1);
  makeTexture();
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.uniform1i(glyphs, 1);
  gl.activeTexture(gl.TEXTURE2);
  letterTexture = makeTexture();
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.uniform1i(gl.getUniformLocation(program, 'letterMask'), 2);
  gl.activeTexture(gl.TEXTURE0);
 }
 function makeTexture() {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
 }

 const flatMesh = {vertices:new Float32Array([
   -1, 1, 0, 1,   1, 1, 1, 1,   1,-1, 1, 0,
   -1, 1, 0, 1,   1,-1, 1, 0,  -1,-1, 0, 0
 ])};
 return function renderProjection(source, background, ink, mirrored, width, height, effect, amount, time, direction, letterMask = null) {
  if (!source.width || !source.height) return;
  if (!gl) init();
  if (output.width !== width || output.height !== height) {
    output.width = width;
    output.height = height;
  }
  gl.viewport(0, 0, output.width, output.height);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const mesh = mapper.active ? mapper.mesh : flatMesh;
  if (mesh !== previousMesh) {
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.DYNAMIC_DRAW);
    previousMesh = mesh;
  }
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(uv);
  gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 16, 8);
  const {scale, x, y} = mapper.active ? mapper.placement : {scale:100, x:0, y:0};
  gl.uniform3f(placement, scale / 100, x / 100, y / 100);
  gl.uniform3fv(backgroundColor, background);
  gl.uniform3fv(textColor, ink);
  gl.uniform1i(mirror, Number(mirrored));
  gl.uniform4f(visual, effect, amount, time, direction);
  gl.uniform2f(dimensions, width, height);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  if (letterMask) {
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, letterTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, letterMask);
    gl.activeTexture(gl.TEXTURE0);
  }
  gl.drawArrays(gl.TRIANGLES, 0, mesh.vertices.length / 4);
 };
}

