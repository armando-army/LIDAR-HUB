import {LiDARClient,ZoneTriggers} from './lidar-client.mjs';
import {normalizedContact,surfaceSettings,canvasPosition,pulseRadii} from './input-core.mjs';
const $=id=>document.getElementById(id),panel=$('studioPanel'),stage=$('stage');
const KEY='umbral-2.0-copia.input.v1';
const localStudio = location.protocol === 'http:' &&
  ['127.0.0.1','localhost','[::1]'].includes(location.hostname) && location.port === '8767';
const transport = $('inputTransport');
const studioUrl = localStudio ? new URL('/', location.href) : new URL('http://127.0.0.1:8767/');
$('openStudio').href = studioUrl.href;
$('openLocalWork').hidden = localStudio;
if (!localStudio) {
  transport.value = 'websocket';
  transport.querySelector('[value=json]').disabled = true;
}
$('inputInstructions').textContent = localStudio
  ? 'Conectá el sensor en Studio, aprendé el fondo, calibrá el área y activá Salida → JSON. Dejá Studio abierto en este mismo navegador.'
  : 'Para usar el sensor, abrí esta copia desde Studio local con Salida → JSON. Desde el Hub también podés habilitar Salida → WebSocket en Studio y pegar acá el enlace si Chrome permite la conexión local.';
const options={inputEnabled:true,showInputPointers:true,showInputGrid:false,swapXY:false,flipOutputX:false,flipOutputY:false,interactionMode:'zones'};
try{const saved=JSON.parse(localStorage.getItem(KEY));for(const key of Object.keys(options))if(typeof saved?.[key]===typeof options[key])options[key]=saved[key];}catch{}
let client=null,payload=null,lastReceived=0,pointers=new Map(),zones=new ZoneTriggers(),trails=new Map();
const signalTimeout=()=> $('inputTransport').value==='websocket'?1800:850;
let state='Esperando datos de LiDAR Studio. Habilitá la salida JSON.',streamError='';
const grid=document.createElement('div');grid.id='studioGrid';grid.hidden=true;stage.append(grid);
const quick=document.createElement('button');quick.id='studioQuick';quick.textContent='LiDAR Studio · esperando';document.body.append(quick);
const pointerQuick=document.createElement('button');pointerQuick.id='pointerQuick';pointerQuick.type='button';document.body.append(pointerQuick);
function syncPointerControls(){
  $('showInputPointers').checked=options.showInputPointers;
  for(const button of [$('toggleCircles'),pointerQuick]){
    const label=options.showInputPointers?'Ocultar círculos':'Mostrar círculos';
    if(button.textContent!==label)button.textContent=label;
    button.setAttribute('aria-pressed',String(options.showInputPointers));
  }
}
function togglePointers(){options.showInputPointers=!options.showInputPointers;save();renderStatus();}
$('toggleCircles').onclick=pointerQuick.onclick=togglePointers;
function save(){try{localStorage.setItem(KEY,JSON.stringify(options));}catch{}}
function clear(){payload=null;lastReceived=0;zones=new ZoneTriggers();trails.clear();for(const p of pointers.values())p.remove();pointers.clear();}
function updateMode(){window.umbraLidarActive=options.inputEnabled;if(options.inputEnabled)window.umbraSurface?.stopCamera();grid.hidden=!options.showInputGrid||!options.inputEnabled;}
function renderStatus(){
  syncPointerControls();
  const live=lastReceived&&Date.now()-lastReceived<signalTimeout();
  const contacts=live&&payload?.calibrated?payload.contacts.length:0;
  const surface=surfaceSettings(payload?.surface);
  const label=streamError||(!options.inputEnabled?'Entrada de manos desactivada':!live?state:!payload.calibrated?'Datos recibidos · falta calibrar el área':`${payload.simulated?'SIMULACIÓN · ':''}${contacts} contacto(s) · entrada activa`);
  $('inputState').textContent=label;$('inputBadge').textContent=label;quick.textContent=live?`LiDAR Studio · ${contacts} manos`:'LiDAR Studio · sin datos';
  $('inputStats').textContent=`${surface.width} × ${surface.height} m · zonas ${Math.round(surface.zoneSize*100)} cm · ${$('inputTransport').value==='json'?'JSON local':'WebSocket'}`;
  grid.style.setProperty('--zone-x',surface.zoneSize/surface.width*100+'%');grid.style.setProperty('--zone-y',surface.zoneSize/surface.height*100+'%');
  const shown=new Set();
  if(live&&options.inputEnabled&&options.showInputPointers&&!panel.open&&payload?.calibrated){for(const p of payload.contacts){shown.add(p.id);let el=pointers.get(p.id);if(!el){el=document.createElement('div');el.className='studio-pointer';el.setAttribute('aria-hidden','true');pointers.set(p.id,el);stage.append(el);}el.style.left=p.x*100+'%';el.style.top=p.y*100+'%';el.textContent=p.id;}}
  for(const [id,el] of pointers)if(!shown.has(id)){el.remove();pointers.delete(id);}
}
function receive(value){
  if(!value||!Array.isArray(value.contacts))return;
  payload={...value,surface:surfaceSettings(value.surface),contacts:value.contacts.map(p=>normalizedContact(p,options)).filter(Boolean)};
  lastReceived=Date.now();streamError='';renderStatus();
}
function reconnect(){
  const previous = client;
  client = null;
  previous?.close();
  clear();
  streamError = '';
  const websocket = transport.value === 'websocket';
  $('wsSettings').hidden = !websocket;
  state = websocket
    ? 'LiDAR en el Hub · abrí la copia local o ingresá el enlace WebSocket de Studio.'
    : 'Esperando JSON de Studio · activá Salida → JSON en esta misma dirección.';
  const endpoint = $('wsUrl').value.trim();
  if (websocket && !endpoint) {
    renderStatus();
    return;
  }
  try {
    const url = websocket ? new URL(endpoint) : null;
    if (url && (!['ws:','wss:'].includes(url.protocol) ||
        !['127.0.0.1','localhost','[::1]'].includes(url.hostname))) {
      throw Error('Pegá el enlace WebSocket local de LiDAR Studio.');
    }
    const connection = new LiDARClient(url ? {url:url.href,timeout:1800} : {});
    client = connection;
    connection.addEventListener('contacts', ({detail}) => {
      if (client !== connection) return;
      if (detail.disconnected) {
        clear();
        state = 'Sin datos recientes · verificá la salida en LiDAR Studio.';
        renderStatus();
        return;
      }
      receive(detail);
    });
    connection.socket?.addEventListener('open', () => {
      if (client !== connection) return;
      state = 'WebSocket conectado · esperando datos de Studio.';
      renderStatus();
    });
    connection.socket?.addEventListener('error', () => {
      if (client !== connection) return;
      streamError = 'Chrome no pudo abrir el enlace local. Revisá que Studio esté abierto, copiá un enlace nuevo o abrí esta copia local con JSON.';
      renderStatus();
    });
    connection.socket?.addEventListener('close', () => {
      if (client !== connection) return;
      clear();
      state = 'WebSocket desconectado · revisá Studio y pulsá Reconectar entrada.';
      renderStatus();
    });
  } catch (error) {
    streamError = error.message;
  }
  renderStatus();
}
function openPanel(){panel.showModal();renderStatus();}
$('studioOpen').onclick=quick.onclick=openPanel;$('studioClose').onclick=()=>panel.close();
$('inputReconnect').onclick=transport.onchange=reconnect;
for(const key of Object.keys(options)){const input=$(key);if(input.type==='checkbox')input.checked=options[key];else input.value=options[key];input.onchange=()=>{options[key]=input.type==='checkbox'?input.checked:input.value;if(!['showInputPointers','showInputGrid'].includes(key))clear();save();if(key==='inputEnabled'||key==='showInputGrid')updateMode();renderStatus();};}
addEventListener('keydown',e=>{if(e.key.toLowerCase()==='l'&&!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();panel.open?panel.close():openPanel();}});
function tick(now){
  const surface=window.umbraSurface,live=lastReceived&&Date.now()-lastReceived<signalTimeout();
  if(!live&&lastReceived){clear();state='Sin datos recientes. Revisá LiDAR Studio y mantené habilitada la salida.';}
  if(surface&&live&&payload?.calibrated&&options.inputEnabled&&!panel.open&&!window.umbraProjection?.editing&&!$('mod').classList.contains('on')){
    const stageRect=stage.getBoundingClientRect(),canvasRect=surface.imageRect(),radii=pulseRadii(payload.surface,stageRect,canvasRect);
    const project = p => {
      const mapper = window.umbraProjection;
      const hit = mapper ? mapper.inputPoint(p.x,p.y) : p;
      return hit && canvasPosition(hit,stageRect,canvasRect);
    };
    const pulse = p => { if (p) surface.pulse(p.x,p.y,radii.x,radii.y); };
    if(options.interactionMode==='zones'){
      for(const event of zones.update(payload,now)){pulse(project(event) || project(event.contact));}
    }else{
      const current=new Map();for(const p of payload.contacts){const old=trails.get(p.id);if(!old||((Math.hypot(p.x-old.x,p.y-old.y)>.002||now-old.t>=payload.surface.repeatMs)&&now-old.t>=45)){pulse(project(p));current.set(p.id,{...p,t:now});}else current.set(p.id,old);}trails=current;
    }
  }else{zones=new ZoneTriggers();trails.clear();}
  renderStatus();requestAnimationFrame(tick);
}
addEventListener('pagehide',()=>client?.close());
addEventListener('pageshow',event=>{if(event.persisted)reconnect();});
updateMode();reconnect();requestAnimationFrame(tick);
