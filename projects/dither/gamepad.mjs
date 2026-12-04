const directions = [
  ['left', 'izquierda'], ['right', 'derecha'], ['up', 'arriba'], ['down', 'abajo']
];

const defaults = {
  left: { axis: 0, sign: -1 }, right: { axis: 0, sign: 1 },
  up: { axis: 1, sign: -1 }, down: { axis: 1, sign: 1 },
  wave: { button: 0 }, pattern: { button: 1 }
};

// The tested 0079:0006 encoder presents the mounted stick on rotated axes.
const arcadeStick = {
  left: {axis: 0, sign: 1}, right: {axis: 0, sign: -1},
  up: {axis: 1, sign: 1}, down: {axis: 1, sign: -1}
};
const arcadeActions = {wave: {axis: 1, sign: -1}, pattern: {axis: 1, sign: 1}};
const priorityKey = 'dither.gamepad.buttonPriority';
const isArcade = id => /\b0079\b.*\b0006\b/i.test(id);
const key = 'dither.gamepad.v1';
const byId = id => document.getElementById(id);
const pressed = button => typeof button === 'number' ? button > 0.5
  : Boolean(button?.pressed || button?.value > 0.5);
const axis = (pad, index) => {
  const value = pad.axes[index];
  return Number.isFinite(value) && Math.abs(value) <= 1 ? value : 0;
};
const bindingStrength = (pad, binding) => {
  if ('button' in binding) return Number(pressed(pad.buttons[binding.button]));
  const amount = axis(pad, binding.axis) * binding.sign;
  return Math.max(0, (amount - 0.25) / 0.75);
};

const actionThreshold = 0.4;
const matches = (first, second) => 'button' in first
  ? first.button === second.button
  : first.axis === second.axis && first.sign === second.sign;
const usesStickInput = (profile, binding) =>
  directions.some(([name]) => matches(profile[name], binding));
const describesInput = binding => 'button' in binding
  ? `botón ${binding.button + 1}`
  : `eje ${binding.axis + 1} ${binding.sign > 0 ? '+' : '−'}`;
const activeInput = (binding, buttons, axes) => 'button' in binding
  ? Boolean(buttons[binding.button])
  : (axes[binding.axis] || 0) * binding.sign >= actionThreshold;

export function installGamepad({onMove, onPause, onWave, onPattern}) {
  const panel = byId('usbPanel');
  const list = byId('usbDevice');
  const enabled = byId('usbEnabled');
  const priority = byId('usbButtonPriority');
  const rotate = byId('usbRotateStick');
  const rotationKey = 'dither.gamepad.stickTurns';
  let turns = 0;
  try {
    const saved = Number(localStorage.getItem(rotationKey));
    if (Number.isInteger(saved) && saved >= 0 && saved < 4) turns = saved;
  } catch {}
  const showRotation = () => { rotate.textContent = `Girar palanca 90° · ${turns * 90}°`; };
  showRotation();
  rotate.onclick = () => {
    turns = (turns + 1) % 4;
    try { localStorage.setItem(rotationKey, String(turns)); } catch {}
    showRotation();
  };
  try { priority.checked = localStorage.getItem(priorityKey) !== 'false'; } catch {}
  const status = byId('usbStatus');
  const learn = byId('usbLearn');
  const bindings = byId('usbBindings');
  const lastInput = byId('usbLastInput');
  const axesReadout = byId('usbAxes');
  const noInput = 'Todavía no se registraron pulsaciones.';
  let profiles = {};
  try { profiles = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  let selected = '';
  let fingerprint = '';
  let queue = [];
  let previousButtons = [];
  let previousAxes = [];
  let previousPad = '';
  let baseProfile = defaults;
  let currentProfile = defaults;
  let last = 0;

  function refreshActions(profile, connected) {
    for (const id of ['usbStick', 'usbWave', 'usbPattern', 'usbReset']) byId(id).disabled = !connected;
    axesReadout.hidden = !connected;
    const label = binding => !priority.checked && usesStickInput(profile, binding)
      ? 'requiere un botón independiente' : describesInput(binding);
    bindings.textContent = connected
      ? 'Clic / onda: ' + label(profile.wave) + ' · Trama: ' + label(profile.pattern)
      : '';
  }

  function cancel() {
    queue = [];
    learn.hidden = true;
  }

  function prompt() {
    const action = queue[0];
    learn.hidden = !action;
    if (!action) return;
    learn.textContent = action === 'wave' || action === 'pattern'
      ? 'Presioná el botón para ' + (action === 'wave' ? 'disparar la onda.' : 'cambiar la trama.')
      : 'Mové la palanca hacia ' + directions.find(([name]) => name === action)[1] + '.';
  }

  byId('usbStick').onclick = () => { queue = directions.map(([name]) => name); prompt(); };
  byId('usbWave').onclick = () => { queue = ['wave']; prompt(); };
  byId('usbPattern').onclick = () => { queue = ['pattern']; prompt(); };
  list.onchange = () => { selected = list.value; cancel(); };
  enabled.onchange = cancel;
  priority.onchange = () => {
    try { localStorage.setItem(priorityKey, String(priority.checked)); } catch {}
    refreshActions(currentProfile, Boolean(previousPad));
  };
  byId('usbReset').onclick = () => {
    delete profiles[previousPad];
    save();
    currentProfile = baseProfile;
    refreshActions(currentProfile, Boolean(previousPad));
    cancel();
  };
  function save() {
    try { localStorage.setItem(key, JSON.stringify(profiles)); } catch {}
  }

  function devices() {
    try { return Array.from(navigator.getGamepads?.() || []).filter(Boolean); }
    catch { return []; }
  }

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const pads = devices();
    const summary = JSON.stringify(pads.map(pad => [pad.index, pad.id]));
    if (fingerprint !== summary) {
      fingerprint = summary;
      list.replaceChildren(...(pads.length
        ? pads.map(pad => new Option(pad.id || 'Controladora USB', pad.index))
        : [new Option('Sin controladora', '')]));
      if (pads.some(pad => String(pad.index) === selected)) list.value = selected;
      else selected = list.value;
      list.disabled = !pads.length;
      status.textContent = !navigator.getGamepads ? 'Este navegador no admite controladoras USB.'
        : pads.length ? 'Controladora conectada.' : 'Conectá la controladora y accioná la palanca o un botón.';
      cancel();
    }
    const pad = pads.find(value => String(value.index) === selected);
    const id = pad ? JSON.stringify([pad.id, pad.axes.length, pad.buttons.length]) : '';
    // Keep the original physical buttons when upgrading existing assignments.
    const {smaller, larger, wave, pattern, ...stick} = profiles[id] || {};
    const arcade = isArcade(pad?.id || '');
    baseProfile = arcade ? {...defaults, ...arcadeStick, ...arcadeActions} : defaults;
    const profile = {...baseProfile, ...stick, wave: wave ?? smaller ?? baseProfile.wave,
      pattern: pattern ?? larger ?? baseProfile.pattern};
    currentProfile = profile;
    if (previousPad !== id || pad?.index !== tick.previousIndex) {
      previousPad = id;
      tick.previousIndex = pad?.index;
      previousButtons = [];
      previousAxes = pad ? Array.from(pad.axes, (_, index) => axis(pad, index)) : [];
      refreshActions(profile, Boolean(pad));
      lastInput.textContent = noInput;
    }
    if (!pad) { onPause(); return; }
    const buttons = Array.from(pad.buttons, pressed);
    const axes = Array.from(pad.axes, (_, index) => axis(pad, index));
    if (!panel.hidden) {
      const readings = axes.map((value, i) => `E${i + 1} ${value.toFixed(2)}`).join(' · ');
      if (axesReadout.textContent !== readings) axesReadout.textContent = readings;
    }
    const newButton = buttons.findIndex((value, index) => value && !previousButtons[index]);
    const newAxis = axes.findIndex((value, index) =>
      Math.abs(value) >= actionThreshold &&
      (previousAxes[index] || 0) * Math.sign(value) < actionThreshold);
    const input = newButton >= 0 ? {button: newButton}
      : newAxis >= 0 ? {axis: newAxis, sign: Math.sign(axes[newAxis])} : null;
    const justPressed = binding => activeInput(binding, buttons, axes) &&
      !activeInput(binding, previousButtons, previousAxes);
    const wavePressed = (priority.checked || !usesStickInput(profile, profile.wave)) && justPressed(profile.wave);
    const patternPressed = (priority.checked || !usesStickInput(profile, profile.pattern)) && justPressed(profile.pattern);
    previousButtons = buttons;
    previousAxes = axes;

    const action = queue[0];
    if (action && !panel.hidden) {
      if (input) {
        const learningStick = directions.some(([name]) => name === action);
        if (!learningStick && !priority.checked && usesStickInput(profile, input)) {
          lastInput.textContent = `La entrada ${describesInput(input)} mueve el cursor. Probá un botón independiente.`;
          return;
        }
        const opposite = action === 'wave' ? 'pattern' : 'wave';
        if ((action === 'wave' || action === 'pattern') && matches(input, profile[opposite])) {
          profile[opposite] = profile[action];
        }
        profile[action] = input;
        profiles[id] = profile;
        save();
        queue.shift();
        prompt();
        refreshActions(profile, true);
        lastInput.textContent = `Entrada asignada: ${describesInput(input)}.`;
      }
      return;
    }
    if (!enabled.checked || byId('mapPanel')?.hidden === false) {
      onPause();
      if (input) lastInput.textContent = `Entrada detectada: ${describesInput(input)}. Control en pausa.`;
      return;
    }
    const hasCustomStick = directions.some(([name]) => profiles[id]?.[name]);
    const reserved = binding => matches(binding, profile.wave) || matches(binding, profile.pattern);
    const strength = (name, dpad) => Math.max(
      priority.checked && reserved(profile[name]) ? 0 : bindingStrength(pad, profile[name]),
      !arcade && !hasCustomStick && pad.mapping === 'standard' && !reserved({button: dpad})
        ? Number(pressed(pad.buttons[dpad])) : 0
    );
    const x = strength('right', 15) - strength('left', 14);
    const y = strength('down', 13) - strength('up', 12);
    if (x || y) {
      const [dx, dy] = [[x, y], [-y, x], [-x, -y], [y, -x]][turns];
      onMove({x: dx * dt * 55, y: dy * dt * 55});
    }
    if (wavePressed) onWave();
    if (patternPressed) onPattern();
    if (input) {
      const actionName = wavePressed ? 'Clic / onda' : patternPressed ? 'Cambio de trama' : usesStickInput(profile, input) ? 'Movimiento del cursor' : 'Sin acción de onda o trama';
      lastInput.textContent = `Entrada: ${describesInput(input)} · ${actionName}`;
    }
  }

  refreshActions(defaults, false);
  requestAnimationFrame(tick);
  return cancel;
}
