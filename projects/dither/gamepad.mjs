const directions = [
  ['left', 'izquierda'], ['right', 'derecha'], ['up', 'arriba'], ['down', 'abajo']
];

const defaults = {
  left: { axis: 0, sign: -1 }, right: { axis: 0, sign: 1 },
  up: { axis: 1, sign: -1 }, down: { axis: 1, sign: 1 },
  wave: { button: 0 }, pattern: { button: 1 }
};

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

export function installGamepad({onMove, onWave, onPattern}) {
  const panel = byId('usbPanel');
  const list = byId('usbDevice');
  const enabled = byId('usbEnabled');
  const status = byId('usbStatus');
  const learn = byId('usbLearn');
  const bindings = byId('usbBindings');
  const lastInput = byId('usbLastInput');
  const noInput = 'Todavía no se registraron pulsaciones.';
  let profiles = {};
  try { profiles = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  let selected = '';
  let fingerprint = '';
  let queue = [];
  let previousButtons = [];
  let previousAxes = [];
  let previousPad = '';
  let last = 0;

  function describe(profile, name) {
    const binding = profile[name];
    return 'button' in binding ? 'botón ' + (binding.button + 1) : 'eje ' + (binding.axis + 1);
  }

  function refreshActions(profile, connected) {
    for (const id of ['usbStick', 'usbWave', 'usbPattern', 'usbReset']) byId(id).disabled = !connected;
    bindings.textContent = connected
      ? 'Clic / onda: ' + describe(profile, 'wave') + ' · Trama: ' + describe(profile, 'pattern')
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
  byId('usbReset').onclick = () => {
    delete profiles[previousPad];
    save();
    refreshActions(defaults, Boolean(previousPad));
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
    const profile = {...defaults, ...stick, wave: wave ?? smaller ?? defaults.wave,
      pattern: pattern ?? larger ?? defaults.pattern};
    if (previousPad !== id || pad?.index !== tick.previousIndex) {
      previousPad = id;
      tick.previousIndex = pad?.index;
      previousButtons = [];
      previousAxes = pad ? Array.from(pad.axes, (_, index) => axis(pad, index)) : [];
      refreshActions(profile, Boolean(pad));
      lastInput.textContent = noInput;
    }
    if (!pad) return;
    const buttons = Array.from(pad.buttons, pressed);
    const axes = Array.from(pad.axes, (_, index) => axis(pad, index));
    const newButton = buttons.findIndex((value, index) => value && !previousButtons[index]);
    const newAxis = axes.findIndex((value, index) => Math.abs(value) > 0.65 && Math.abs(previousAxes[index] || 0) < 0.5);
    const wavePressed = buttons[profile.wave.button] && !previousButtons[profile.wave.button];
    const patternPressed = buttons[profile.pattern.button] && !previousButtons[profile.pattern.button];
    previousButtons = buttons;
    previousAxes = axes;

    const action = queue[0];
    if (action && !panel.hidden) {
      const isActionButton = action === 'wave' || action === 'pattern';
      const binding = newButton >= 0 ? { button: newButton }
        : !isActionButton && newAxis >= 0 ? { axis: newAxis, sign: Math.sign(axes[newAxis]) } : null;
      if (binding) {
        const opposite = action === 'wave' ? 'pattern' : 'wave';
        if (isActionButton && profile[opposite].button === newButton) profile[opposite] = profile[action];
        profile[action] = binding;
        profiles[id] = profile;
        save();
        queue.shift();
        prompt();
        refreshActions(profile, true);
        if (newButton >= 0) lastInput.textContent = `Botón ${newButton + 1} detectado y asignado.`;
      }
      return;
    }
    if (!enabled.checked || byId('mapPanel')?.hidden === false) {
      if (newButton >= 0) lastInput.textContent = `Botón ${newButton + 1} detectado. Control en pausa.`;
      return;
    }
    const hasCustomStick = directions.some(([name]) => profiles[id]?.[name]);
    const strength = (name, dpad) => Math.max(bindingStrength(pad, profile[name]),
      !hasCustomStick && pad.mapping === 'standard' ? Number(pressed(pad.buttons[dpad])) : 0);
    const x = strength('right', 15) - strength('left', 14);
    const y = strength('down', 13) - strength('up', 12);
    if (x || y) onMove({x: x * dt * 55, y: y * dt * 55});
    if (wavePressed) onWave();
    if (patternPressed) onPattern();
    if (newButton >= 0) {
      const actionName = wavePressed ? 'Clic / onda' : patternPressed ? 'Cambio de trama' : 'Sin acción asignada';
      lastInput.textContent = `Botón ${newButton + 1} · ${actionName}`;
    }
  }

  refreshActions(defaults, false);
  requestAnimationFrame(tick);
  return cancel;
}
