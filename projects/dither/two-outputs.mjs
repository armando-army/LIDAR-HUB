// Same master-frame / popup handshake as Text Scroll Distort; no duplicated video or USB polling.
export function createTwoOutputs({wake}) {
  const panel = document.querySelector('#outputsPanel');
  const toggle = document.querySelector('#outputsToggle');
  const status = document.querySelector('#outputsStatus');
  const slots = [...panel.querySelectorAll('[data-output]')].map(button => ({button, window:null, draw:null, readPads:null}));
  const session = crypto.randomUUID();
  let drive, poll, lastTick = -Infinity, error = '';
  function refresh() {
    let count = 0;
    for (const [index, slot] of slots.entries()) {
      if (slot.window?.closed) { slot.window = null; slot.draw = null; slot.readPads = null; }
      if (slot.window) count++;
      const text = slot.window ? `Salida ${index+1} · ${slot.draw?'enfocar':'conectando'}` : `Abrir salida ${index+1}`;
      if (slot.button.textContent !== text) slot.button.textContent = text;
    }
    const text = error || `${count} de 2 ventanas abiertas`;
    if (status.textContent !== text) status.textContent = text;
  }
  function hidePanel() { panel.hidden = true; toggle.setAttribute('aria-expanded','false'); }
  toggle.onclick = () => { panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded',String(!panel.hidden)); refresh(); };
  function closeAll() {
    for (const slot of slots) { slot.window?.close(); slot.window=null; slot.draw=null; slot.readPads=null; }
    error=''; refresh();
  }
  document.querySelector('#outputsClose').onclick = closeAll;
  for (const [index, slot] of slots.entries()) {
    slot.button.onclick = () => {
      if (slot.window && !slot.window.closed) { slot.window.focus(); return; }
      const url = new URL('output.html',location.href);
      url.searchParams.set('n',index+1);
      url.searchParams.set('v','23');
      const width=Math.max(240, Math.min(800,Math.floor(screen.availWidth/2)-32));
      const height=Math.max(180,Math.min(500,screen.availHeight-100));
      const left=(screen.availLeft||0)+8+index*Math.floor(screen.availWidth/2);
      const top=(screen.availTop||0)+24;
      slot.window=window.open(url,`dither-${session}-${index+1}`,`popup,width=${width},height=${height},left=${left},top=${top}`);
      slot.draw=null; slot.readPads=null;
      error=slot.window?'':'Permití ventanas emergentes del Hub y volvé a abrir la salida.';
      refresh();
    };
  }
  window.ditherOutputs = {
    connect(child, number, draw, readPads) {
      const slot=slots[number-1];
      if (!slot || slot.window!==child || typeof draw!=='function') return false;
      slot.draw=draw; slot.readPads=typeof readPads==='function'?readPads:null; error=''; refresh(); wake(); return true;
    },
    disconnect(child, number) {
      const slot=slots[number-1]; if (slot?.window===child) {slot.draw=null;slot.readPads=null;}
    },
    tick(child, number) {
      const slot=slots[number-1];
      if (slot?.window!==child || !slot.draw) return;
      const now=performance.now();
      if (now-lastTick < 1000/75) return;
      lastTick=now; poll?.(now); drive?.(now);
    }
  };
  window.addEventListener('pagehide',closeAll);
  const monitor=setInterval(refresh,800);
  window.addEventListener('pagehide',()=>clearInterval(monitor),{once:true});
  // Read from the focused output when the master is behind fullscreen windows.
  // Only one snapshot is passed to the original gamepad decoder, so button edges
  // and movement stay shared and a press is never applied twice.
  function readGamepads(masterRead) {
    const read = fn => {try{return fn?.()||[];}catch{return [];}};
    if(document.hasFocus?.()){
      const master=read(masterRead);
      if(master.length)return master;
    }
    const candidates=slots.filter(slot=>slot.draw&&slot.readPads&&!slot.window?.closed);
    for(const slot of candidates){
      try{
        if(slot.window.document.hasFocus()){
          const pads=read(slot.readPads);
          if(pads.length)return pads;
        }
      }catch{}
    }
    const master=read(masterRead);
    if(master.length)return master;
    for(const slot of candidates){
      const pads=read(slot.readPads);
      if(pads.length)return pads;
    }
    return [];
  }
  return {
    hidePanel,
    readGamepads,
    get connected() { return slots.some(slot=>slot.draw&&!slot.window?.closed); },
    setDrive(callback) { drive=callback; },
    setPoll(callback) { poll=callback; },
    publish(canvas) {
      for (const slot of slots) {
        if (!slot.draw || slot.window?.closed) continue;
        try { slot.draw(canvas); }
        catch (err) { slot.draw=null; error='Se perdió una salida. Cerrá esa ventana y volvé a abrirla.'; console.warn(err); }
      }
    }
  };
}
