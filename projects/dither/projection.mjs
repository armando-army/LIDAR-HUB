import {createProjectionMapper} from '../heat-3d/projection-controls.mjs';
const $=id=>document.getElementById(id);

// Inverse of the display transform: mirror horizontally in screen coordinates,
// then undo the rotation to recover the corresponding point in the source.
export function projectionMediaPoint({x,y},rotation,mirrored=false,fit=[1,1]) {
 const px=(x-.5)*fit[0]+.5, v=(y-.5)*fit[1]+.5;
 if(px<0 || px>1 || v<0 || v>1) return null;
 const u=mirrored?1-px:px;
 return [{x:u,y:v},{x:v,y:1-u},{x:1-u,y:1-v},{x:1-v,y:u}][rotation];
}
// Calculate in display space, before undoing image rotation. Preserve the
// source aspect ratio independently from the intentional mapping deformation.
export function projectionAspectFit(sourceWidth,sourceHeight,width,height,rotation=0,mode='cover') {
 const sourceAspect=rotation%2 ? sourceHeight/sourceWidth : sourceWidth/sourceHeight;
 const targetAspect=width/height;
 const ratio=targetAspect/sourceAspect;
 if(!Number.isFinite(ratio)||ratio<=0) return [1,1];
 return mode==='contain'
  ? [Math.max(1,ratio),Math.max(1,1/ratio)]
  : [Math.min(1,ratio),Math.min(1,1/ratio)];
}
export function installProjection({wake, onMode, onError, outputNumber = 0, sharedInput = () => false}){
 const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('../heat-3d/projection.css',import.meta.url);document.head.append(style);
 const ui=document.createElement('div');ui.innerHTML=`<canvas id="projectionView" aria-label="Proyección DITHER calibrada" hidden></canvas><div id="mapOverlay" hidden><canvas id="mapGrid"></canvas><div id="mapPins"></div></div><section id="mapPanel" aria-label="Controles de mapping" hidden><div class="map-heading"><h2>Mapping${outputNumber ? ` · Salida ${outputNumber}` : ''}</h2><button id="mapHide">Ocultar · M</button></div><div class="map-actions"><button id="mapAdd" aria-pressed="false">Añadir punto</button><button id="mapRemove" disabled>Quitar punto</button><button id="mapRotate" aria-keyshortcuts="R">Girar 90° · 0°</button><button id="mapMirror" aria-pressed="false">Espejar horizontal</button><button id="mapReset">Restablecer</button><button id="mapExit">Salir de pantalla completa</button></div>${outputNumber ? '<label>Encuadre de salida <select id="mapAspect"><option value="cover">Llenar sin deformar</option><option value="contain">Imagen completa</option></select></label>' : ''}<fieldset><legend>Escala y posición</legend><label>Escala<input id="mapScale" aria-label="Escala de proyección" type="range" min="25" max="200" value="100"><output>100%</output></label><label>Posición X<input id="mapX" aria-label="Posición X de proyección" type="range" min="-75" max="75" value="0"><output>0%</output></label><label>Posición Y<input id="mapY" aria-label="Posición Y de proyección" type="range" min="-75" max="75" value="0"><output>0%</output></label></fieldset><label class="map-guides"><input id="mapGuides" type="checkbox" checked> Ver guías</label><p id="mapStatus" role="status"></p><p class="map-hint">Seleccioná un punto. Flechas: 1 px · Shift + flechas: 10 px. M muestra u oculta el panel y las guías. R gira 90°. F alterna pantalla completa; Esc sale.</p></section>`;
 document.body.append(ui);
 const mapper=createProjectionMapper($('stage'),outputNumber ? `dither.projection.output-${outputNumber}.v1` : 'dither.projection.v1');
 const canvas=$('projectionView');
 const rotateButton=$('mapRotate');
 const mirrorButton=$('mapMirror');
 const rotationKey=outputNumber ? `dither.projection.output-${outputNumber}.rotation.v1` : 'dither.projection.rotation.v1';
 const mirrorKey=outputNumber ? `dither.projection.output-${outputNumber}.mirror-x.v1` : 'dither.projection.mirror-x.v1';
 const aspectKey=`dither.projection.output-${outputNumber}.aspect.v1`;
 const aspectControl=$('mapAspect');
 let aspectMode='cover',fit=[1,1];
 if(aspectControl){
  try{if(localStorage.getItem(aspectKey)==='contain')aspectMode='contain';}catch{}
  aspectControl.value=aspectMode;
  aspectControl.onchange=()=>{
   aspectMode=aspectControl.value;
   try{localStorage.setItem(aspectKey,aspectMode);}catch{}
   wake();
  };
 }
 let rotation=0, mirrored=false;
 try { mirrored=localStorage.getItem(mirrorKey)==='true'; } catch {}
 try {
  const saved=Number(localStorage.getItem(rotationKey));
  if (Number.isInteger(saved) && saved >= 0 && saved <= 3) rotation=saved;
 } catch {}
 const syncRotation=()=>{ rotateButton.textContent=`Girar 90° · ${rotation * 90}° · R`; };
 syncRotation();
 const syncMirror=()=>{
  mirrorButton.setAttribute('aria-pressed',String(mirrored));
  mirrorButton.textContent=`Espejar horizontal · ${mirrored?'Sí':'No'}`;
 };
 syncMirror();
 function setMirror(value) {
  mirrored=value;
  try { localStorage.setItem(mirrorKey,String(mirrored)); } catch {}
  syncMirror();
  wake();
 }
 mirrorButton.onclick=()=>setMirror(!mirrored);
 function setRotation(value) {
  rotation=value;
  try { localStorage.setItem(rotationKey, String(rotation)); } catch {}
  syncRotation();
  wake();
 }
 rotateButton.onclick=()=>setRotation((rotation+1)%4);
 $('mapReset').addEventListener('click',()=>{setRotation(0);setMirror(false);if(aspectControl){aspectControl.value='cover';aspectControl.onchange();}});
 let gl,program,buffer,texture,position,uv,placement,turn,mirrorX,aspectFit,previousMesh;
 function init(){
  gl=canvas.getContext('webgl',{alpha:false,antialias:true,premultipliedAlpha:false});if(!gl)throw Error('Mapping requiere WebGL.');
  function shader(type,code){const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
  program=gl.createProgram();const v=shader(gl.VERTEX_SHADER,'attribute vec2 position;attribute vec2 uv;uniform vec3 placement;varying highp vec2 texCoord;void main(){texCoord=uv;gl_Position=vec4(position*placement.x+vec2(placement.y,-placement.z)*2.,0.,1.);}');const f=shader(gl.FRAGMENT_SHADER,'precision highp float;varying highp vec2 texCoord;uniform sampler2D image;uniform int turn;uniform bool mirrorX;uniform vec2 aspectFit;void main(){vec2 p=(texCoord-0.5)*aspectFit+0.5;if(any(lessThan(p,vec2(0.0)))||any(greaterThan(p,vec2(1.0)))){gl_FragColor=vec4(0.,0.,0.,1.);return;}if(mirrorX)p.x=1.-p.x;if(turn==1)p=vec2(1.-p.y,p.x);else if(turn==2)p=1.-p;else if(turn==3)p=vec2(p.y,1.-p.x);gl_FragColor=texture2D(image,p);}');gl.attachShader(program,v);gl.attachShader(program,f);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.deleteShader(v);gl.deleteShader(f);
  position=gl.getAttribLocation(program,'position');uv=gl.getAttribLocation(program,'uv');placement=gl.getUniformLocation(program,'placement');turn=gl.getUniformLocation(program,'turn');mirrorX=gl.getUniformLocation(program,'mirrorX');aspectFit=gl.getUniformLocation(program,'aspectFit');buffer=gl.createBuffer();texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
 }
 const fullscreen = () => document.fullscreenElement === document.documentElement ||
   document.body.classList.contains('dither-full-window');
 let entering = false;
 let clean = false;
 function sync() {
  onMode(fullscreen() || clean);
  wake();
 }
 function showMapping(edit) {
  mapper.show(edit);
  sync();
 }
 async function enter(edit) {
  if (entering) return;
  entering = true;
  try {
   if (!gl) init();
   if (!fullscreen()) {
    try { await document.documentElement.requestFullscreen(); }
    catch { document.body.classList.add('dither-full-window'); }
   }
   mapper.show(true);
   canvas.hidden = false;
   document.body.classList.add('dither-projection-full');
   showMapping(edit);
  } catch (error) {
   onError(error.message);
  } finally {
   entering = false;
  }
 }
 function normal() {
  if (outputNumber) { document.body.classList.remove('dither-full-window'); mapper.show(false); sync(); return; }
  mapper.close();
  canvas.hidden = true;
  document.body.classList.remove('dither-projection-full', 'dither-full-window');
  sync();
 }
 async function exit() {
  if (document.fullscreenElement) {
   try { await document.exitFullscreen(); }
   catch { return; }
  }
  normal();
 }
 const toggleFullscreen = () => fullscreen() ? exit() : enter(false);
 const toggleMapping = () => fullscreen() ? showMapping(!mapper.editing) : enter(true);
 function toggleControls() {
  if (fullscreen()) {
   if (mapper.editing) showMapping(false);
   return;
  }
  clean = !clean;
  sync();
 }
 $('fullscreen').onclick = toggleFullscreen;
 $('mapping').onclick = toggleMapping;
 $('hide').onclick = toggleControls;
 $('mapHide').onclick = () => showMapping(false);
 $('mapExit').onclick = exit;
 document.addEventListener('fullscreenchange', () => {
  if (!fullscreen()) normal();
  else { mapper.resize(); wake(); }
 });
 document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && fullscreen()) { exit(); return; }
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
      event.target.isContentEditable || event.target.matches('textarea,select,input:not([type=range]):not([type=checkbox])')) return;
  const action = {f: toggleFullscreen, m: toggleMapping, h: toggleControls, r: () => setRotation((rotation+1)%4)}[event.key.toLowerCase()];
  if (!action) return;
  event.preventDefault();
  action();
 });
 for (const type of ['input', 'change', 'click', 'pointerdown', 'pointermove', 'keydown']) {
  ui.addEventListener(type, wake);
 }
 const observer = new ResizeObserver(() => { mapper.resize(); wake(); });
 observer.observe($('stage'));
 if (outputNumber) {
  init();
  mapper.show(true);
  mapper.show(false);
  canvas.hidden = false;
  document.body.classList.add('dither-projection-full');
 }
 return {
  get swapsDimensions() { return mapper.active && rotation % 2 === 1; },
  inputPoint(x, y, fromJoystick = false) {
   if (fromJoystick && sharedInput()) return {x,y};
   if (mapper.editing) return null;
   const point=mapper.inputPoint(x, y);
   if (!point || !mapper.active) return point;
   return projectionMediaPoint(point,rotation,mirrored,fit);
  },
  render(source) {
   if (!mapper.active || !gl || !source.width || !source.height) return;
   const density=Math.min(window.devicePixelRatio || 1,2);
   const width=outputNumber ? Math.max(1,Math.round(window.innerWidth*density)) : this.swapsDimensions ? source.height : source.width;
   const height=outputNumber ? Math.max(1,Math.round(window.innerHeight*density)) : this.swapsDimensions ? source.width : source.height;
   if (canvas.width!==width || canvas.height!==height) { canvas.width=width; canvas.height=height; }
   gl.useProgram(program);
   gl.uniform1i(turn,rotation);
   gl.uniform1i(mirrorX,mirrored?1:0);
   fit=projectionAspectFit(source.width,source.height,width,height,rotation,aspectMode);
   gl.uniform2f(aspectFit,...fit);
   gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
   if(previousMesh!==mapper.mesh){gl.bufferData(gl.ARRAY_BUFFER,mapper.mesh.vertices,gl.DYNAMIC_DRAW);previousMesh=mapper.mesh;}
   gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,16,0);gl.enableVertexAttribArray(uv);gl.vertexAttribPointer(uv,2,gl.FLOAT,false,16,8);gl.uniform3f(placement,mapper.placement.scale,mapper.placement.x,mapper.placement.y);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);gl.drawArrays(gl.TRIANGLES,0,mapper.mesh.vertices.length/4);
  }
 };
}
