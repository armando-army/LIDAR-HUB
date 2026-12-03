const directions = [
  ['left', 'izquierda'], ['right', 'derecha'], ['up', 'arriba'], ['down', 'abajo']
];

const defaults = {
  left: { axis: 0, sign: -1 }, right: { axis: 0, sign: 1 },
  up: { axis: 1, sign: -1 }, down: { axis: 1, sign: 1 },
  smaller: { button: 0 }, larger: { button: 1 }
};

const key = 'dither.gamepad.v1';
const byId = id => document.getElementById(id);
const pressed = (pad, index) => Boolean(pad.buttons[index]?.pressed || pad.buttons[index]?.value > 0.5);
const axis = (pad, index) => {
  const value = pad.axes[index];
  return Number.isFinite(value) && Math.abs(value) <= 1 ? value : 0;
};
const bindingStrength = (pad, binding) => {
  if ('button' in binding) return Number(pressed(pad, binding.button));
  const amount = axis(pad, binding.axis) * binding.sign;
  return Math.max(0, (amount - 0.25) / 0.75);
};

export function installGamepad(onTransform) {
  const panel = byId('usbPanel');
  const list = byId('usbDevice');
  const enabled = byId('usbEnabled');
  const status = byId('usbStatus');
  const learn = byId('usbLearn');
  const bindings = byId('usbBindings');
  let profiles = {};
  try { profiles = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  let selected = '';
  let fingerprint = '';
  let queue = [];
  let previousButtons = [];
  let previousAxes = [];
  let previousPad = '';
  let previousZoom = 0;
  let zoomAt = 0;
  let last = 0;

  function describe(profile, name) {
    const binding = profile[name];
    return 'button' in binding ? 'botón ' + (binding.button + 1) : 'eje ' + (binding.axis + 1);
  }

  function refreshActions(profile, connected) {
    for (const id of ['usbStick', 'usbSmaller', 'usbLarger', 'usbReset']) byId(id).disabled = !connected;
    bindings.textContent = connected
      ? 'Reducir: ' + describe(profile, 'smaller') + ' · Ampliar: ' + describe(profile, 'larger')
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
    learn.textContent = action === 'smaller' || action === 'larger'
      ? 'Presioná el botón para ' + (action === 'smaller' ? 'reducir.' : 'ampliar.')
      : 'Mové la palanca hacia ' + directions.find(([name]) => name === action)[1] + '.';
  }

  byId('usbStick').onclick = () => { queue = directions.map(([name]) => name); prompt(); };
  byId('usbSmaller').onclick = () => { queue = ['smaller']; prompt(); };
  byId('usbLarger').onclick = () => { queue = ['larger']; prompt(); };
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
    if (now - last < 25) return;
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
    const profile = { ...defaults, ...profiles[id] };
    if (previousPad !== id || pad?.index !== tick.previousIndex) {
      previousPad = id;
      tick.previousIndex = pad?.index;
      previousButtons = pad?.buttons.map((_, index) => pressed(pad, index)) || [];
      previousAxes = pad?.axes.map((_, index) => axis(pad, index)) || [];
      previousZoom = 0;
      refreshActions(profile, Boolean(pad));
    }
    if (!pad) return;
    const buttons = pad.buttons.map((_, index) => pressed(pad, index));
    const axes = pad.axes.map((_, index) => axis(pad, index));
    const newButton = buttons.findIndex((value, index) => value && !previousButtons[index]);
    const newAxis = axes.findIndex((value, index) => Math.abs(value) > 0.65 && Math.abs(previousAxes[index] || 0) < 0.5);
    previousButtons = buttons;
    previousAxes = axes;

    const action = queue[0];
    if (action && !panel.hidden) {
      const zoomButton = action === 'smaller' || action === 'larger';
      const binding = newButton >= 0 ? { button: newButton }
        : !zoomButton && newAxis >= 0 ? { axis: newAxis, sign: Math.sign(axes[newAxis]) } : null;
      if (binding) {
        const opposite = action === 'smaller' ? 'larger' : 'smaller';
        if (zoomButton && profile[opposite].button === newButton) profile[opposite] = profile[action];
        profile[action] = binding;
        profiles[id] = profile;
        save();
        queue.shift();
        prompt();
        refreshActions(profile, true);
      }
      previousZoom = 0;
      return;
    }
    if (!enabled.checked || byId('mapPanel')?.hidden === false) {
      previousZoom = 0;
      return;
    }
    const hasCustomStick = directions.some(([name]) => profiles[id]?.[name]);
    const strength = (name, dpad) => Math.max(bindingStrength(pad, profile[name]),
      !hasCustomStick && pad.mapping === 'standard' ? Number(pressed(pad, dpad)) : 0);
    const x = strength('right', 15) - strength('left', 14);
    const y = strength('down', 13) - strength('up', 12);
    const zoom = Number(pressed(pad, profile.larger.button)) - Number(pressed(pad, profile.smaller.button));
    let scale = 0;
    if (zoom && (zoom !== previousZoom || now >= zoomAt)) {
      scale = zoom * 5;
      zoomAt = now + (zoom !== previousZoom ? 340 : 100);
    }
    previousZoom = zoom;
    if (x || y || scale) onTransform({ x: x * dt * 55, y: y * dt * 55, scale });
  }

  requestAnimationFrame(tick);
  return cancel;
}
