import {createProjectionMapper} from '../heat-3d/projection-controls.mjs';

const byId = id => document.getElementById(id);
const stage = byId('stage');
const body = document.body;

const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = new URL('../heat-3d/projection.css', import.meta.url);
document.head.append(style);

const controls = document.createElement('div');
controls.innerHTML = '<div id="mapOverlay" hidden><canvas id="mapGrid"></canvas><div id="mapPins"></div></div><section id="mapPanel" aria-label="Controles de mapping" hidden><div class="map-heading"><h2>Mapping</h2><button id="mapHide">Ocultar · M</button></div><div class="map-actions"><button id="mapAdd" aria-pressed="false">Añadir punto</button><button id="mapRemove" disabled>Quitar punto</button><button id="mapReset">Restablecer</button><button id="mapExit">Salir de pantalla completa</button></div><fieldset><legend>Escala y posición</legend><label>Escala<input id="mapScale" aria-label="Escala de proyección" type="range" min="25" max="200" value="100"><output>100%</output></label><label>Posición X<input id="mapX" aria-label="Posición X de proyección" type="range" min="-75" max="75" value="0"><output>0%</output></label><label>Posición Y<input id="mapY" aria-label="Posición Y de proyección" type="range" min="-75" max="75" value="0"><output>0%</output></label></fieldset><label class="map-guides"><input id="mapGuides" type="checkbox" checked> Ver guías</label><p id="mapStatus" role="status"></p><p class="map-hint">Seleccioná un punto. Flechas: 1 px · Shift + flechas: 10 px. M oculta o muestra este panel. Esc sale.</p></section>';
body.append(controls);

const mapper = createProjectionMapper(stage, 'umbral-2.0-copia.projection.v1');
window.umbraProjection = mapper;

function leave() {
  mapper.close();
  body.classList.remove('clean', 'cfgoff');
  window.umbraSurface?.fit();
  byId('ov').style.display = byId('vm').checked ? 'block' : 'none';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function enter(edit) {
  body.classList.add('clean', 'cfgoff');
  byId('ov').style.display = 'none';
  if (!mapper.active) mapper.show(true);
  mapper.show(edit);
  window.umbraSurface?.fit();
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.()?.catch(() => {});
}

byId('fs').onclick = () => enter(false);
byId('mapping').onclick = () => enter(true);
byId('mapHide').onclick = () => mapper.show(false);
byId('mapExit').onclick = byId('ex').onclick = leave;
byId('c').ondblclick = () => { if (mapper.active) leave(); };
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && mapper.active) leave();
});
new ResizeObserver(() => mapper.resize()).observe(stage);

document.addEventListener('keydown', event => {
  if (byId('studioPanel').open || byId('mod').classList.contains('on')) return;
  if (event.key === 'Escape' && mapper.active) {
    leave();
    return;
  }
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
      event.target.isContentEditable || event.target.matches('input, textarea, select')) return;
  switch (event.key.toLowerCase()) {
    case 'f':
      enter(false);
      break;
    case 'm':
      if (mapper.active) mapper.show(!mapper.editing);
      else enter(true);
      break;
    case 'h':
      if (mapper.active) body.classList.toggle('cfgoff');
      else body.classList.toggle('hide-work-controls');
      window.umbraSurface?.fit();
      break;
  }
});
if (location.hash === '#clean') enter(false);
