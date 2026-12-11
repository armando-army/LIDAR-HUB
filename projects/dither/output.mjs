import {installProjection} from './projection.mjs?v=23';

const number=Number(new URLSearchParams(location.search).get('n'));
const status=document.querySelector('#status');
const toolbar=document.querySelector('#toolbar');
const showStatus=message=>{status.textContent=message;status.hidden=!message;};
if (![1,2].includes(number)) showStatus('Abrí una salida desde el panel 2 salidas de DITHER.');
else {
  document.title=`DITHER · Salida ${number}`;
  document.querySelector('#outputLabel').textContent=`DITHER · Salida ${number}`;
  try {
    const projection=installProjection({
      outputNumber:number, wake:()=>{},
      onMode:hide=>{toolbar.hidden=hide;}, onError:showStatus
    });
    // Copy each master frame immediately while its WebGL drawing buffer is valid.
    let connected=false;
    const controller=()=>{try{return window.opener?.ditherOutputs;}catch{return null;}};
    const draw=canvas=>{projection.render(canvas);showStatus('');};
    // Run in this window's browsing context, not the background master.
    // Copy only the data needed by the existing 0079:0006 decoder.
    const readPads=()=>{
      try{
        return Array.from(navigator.getGamepads?.()||[]).filter(Boolean).map(pad=>({
          id:pad.id,index:pad.index,mapping:pad.mapping,axes:Array.from(pad.axes),
          buttons:Array.from(pad.buttons,b=>({pressed:b.pressed,value:b.value}))
        }));
      }catch{return [];}
    };
    function drive() {
      const parent=controller();
      if (!parent) {
        connected=false;
        showStatus('Abrí esta ventana desde DITHER y mantené abierto el controlador.');
      } else {
        if (!connected) {
          connected=parent.connect(window,number,draw,readPads);
          if (!connected) showStatus('Esperando conexión con DITHER…');
        }
        if (connected) parent.tick(window,number);
      }
      requestAnimationFrame(drive);
    }
    requestAnimationFrame(drive);
    window.addEventListener('pagehide',()=>controller()?.disconnect(window,number));
  } catch(error) { showStatus(error.message); }
}
