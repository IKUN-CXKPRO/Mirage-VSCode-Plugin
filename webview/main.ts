import {Rfb} from './rfb';
declare function acquireVsCodeApi():{postMessage:(m:unknown)=>void};
const vscode=acquireVsCodeApi();
const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const canvas=$<HTMLCanvasElement>('screen'), select=$<HTMLSelectElement>('devices'),stage=$('stage'), shell=$('shell');
let rfb:Rfb|undefined, device:any, generation='',win=false,zoom=1,profile:any;
let down=false,last={x:0,y:0},lastMove=0,wheelTimer:ReturnType<typeof setTimeout>|undefined;
let pressedKeys=new Set<string>();
const portInput=$<HTMLInputElement>('astroboxPort'),portError=$('astroboxPortError');
if(!portInput.value)portInput.value=portInput.dataset.defaultPort!;
let savedPort=portInput.value,portSaving=false,pendingInstall=false;
const zh=document.documentElement.lang.startsWith('zh');
const t=(en:string,cn:string)=>zh?cn:en;
const post=(type:string,extra:Record<string,unknown>={})=>vscode.postMessage({type,generation,id:device?.id,...extra});
function savePort(){
  if(portSaving)return;
  const value=portInput.value,port=Number(value);
  const valid=/^\d+$/.test(value)&&Number.isInteger(port)&&port>=1&&port<=65535;
  const message=valid?'':t('Enter a port between 1 and 65535.','请输入 1 到 65535 之间的端口。');
  portInput.setCustomValidity(message);portError.textContent=message;portError.hidden=!message;
  if(!valid){portInput.reportValidity();return;}
  if(value===savedPort)return;
  portSaving=true;portInput.disabled=true;vscode.postMessage({type:'setAstroBoxPort',port});
}
portInput.onchange=savePort;
portInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();savePort();}};
portInput.oninput=()=>{portInput.setCustomValidity('');portError.hidden=true;};
function point(e:PointerEvent|WheelEvent) {const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(canvas.width-1,(e.clientX-r.left)/r.width*canvas.width)),y:Math.max(0,Math.min(canvas.height-1,(e.clientY-r.top)/r.height*canvas.height))};}
function touch(p:{x:number;y:number},pressed:boolean) {
  last=p;down=pressed;if(!rfb) return;
  if(win) post('touch',{x:p.x,y:p.y,down:pressed,width:canvas.width,height:canvas.height});
  else rfb.pointer(p.x,p.y,pressed);
}
function release() {
  clearTimeout(wheelTimer);if(down) touch(last,false);
  for(const qcode of pressedKeys) post('key',{qcode,down:false});pressedKeys.clear();
}
canvas.onpointerdown=e=>{if(e.button!==0) return;e.preventDefault();release();canvas.setPointerCapture(e.pointerId);canvas.focus();touch(point(e),true);};
canvas.onpointermove=e=>{if(down&&Date.now()-lastMove>=16) {lastMove=Date.now();touch(point(e),true);}};
canvas.onpointerup=e=>{if(down) touch(point(e),false);};
canvas.onpointercancel=release;canvas.onlostpointercapture=release;window.onblur=release;
canvas.onwheel=e=>{
  e.preventDefault();if(!rfb) return;
  if(!down) touch(point(e),true);
  const factor=e.deltaMode===1?16:1;
  touch({x:Math.max(0,Math.min(canvas.width-1,last.x-e.deltaX*factor)),y:Math.max(0,Math.min(canvas.height-1,last.y-e.deltaY*factor))},true);
  clearTimeout(wheelTimer);wheelTimer=setTimeout(release,100);
};
function fit() {
  const padding=24, w=canvas.width||profile?.screen.width||1,h=canvas.height||profile?.screen.height||1;
  const ratio=Math.max(0.01,Math.min((stage.clientWidth-padding)/w,(stage.clientHeight-padding)/h))*zoom;
  canvas.style.width=w*ratio+'px';canvas.style.height=h*ratio+'px';
  const radius=profile?.screen.shape==='circle'?'50%':(profile?.screen.cornerRadius??0)*ratio+'px';
  canvas.style.borderRadius=radius;shell.style.borderRadius=profile?.screen.shape==='circle'?'50%':(profile?.screen.cornerRadius??0)*ratio+6+'px';
}
new ResizeObserver(fit).observe(stage);
select.onchange=()=>{release();vscode.postMessage({type:'select',id:select.value});};
for(const button of document.querySelectorAll<HTMLButtonElement>('[data-action]')) button.onclick=()=>{
  if(button.dataset.action==='zoomIn') {zoom=Math.min(3,zoom+0.25);fit();}
  else if(button.dataset.action==='zoomOut') {zoom=Math.max(0.25,zoom-0.25);fit();}
  else if(button.dataset.action==='astrobox'){savePort();if(!portError.hidden)return;if(portSaving){pendingInstall=true;return;}post('action',{action:'astrobox'});}
  else post('action',{action:button.dataset.action});
};
window.onmessage=e=>{
  const m=e.data;
  if(m.type==='astroboxPort'){
    savedPort=String(m.port||portInput.dataset.defaultPort);
    if(m.saved||(!portSaving&&document.activeElement!==portInput))portInput.value=savedPort;
    if(m.saved){portSaving=false;portInput.disabled=false;}
    portInput.setCustomValidity(m.error??'');portError.textContent=m.error??'';portError.hidden=!m.error;
    if(m.saved&&pendingInstall){pendingInstall=false;if(!m.error)post('action',{action:'astrobox'});}
    return;
  }
  if(m.type==='release') {release();return;}
  if(m.type==='devices') {
    select.replaceChildren(...m.devices.map((d:any)=>{const option=document.createElement('option');option.value=d.id;option.textContent=`${d.name} · ${d.state==='running'?t('Running','运行中'):d.state==='unknown'?t('Unknown','未知'):t('Stopped','已停止')}`;return option;}));
    select.value=m.selected??'';device=m.devices.find((d:any)=>d.id===m.selected);
    $('details').textContent=device?`${device.profileID} · ${device.firmwareVersion}`:t('No devices. Open Mirage to create one.','未发现设备，请先在 Mirage 中创建设备。');
    if(!device) $('connection').textContent=t('No device','无设备');
  }
  if(m.type==='connect') {
    release();rfb?.dispose();rfb=undefined;generation=m.generation;win=m.windows;device=m.device;profile=device?.profile;
    shell.classList.toggle('frame',m.frame);canvas.hidden=!m.url;
    $('keys').replaceChildren();
    for(const key of profile?.buttons??[]) {
      const b=document.createElement('button');b.textContent=key.title;b.title=key.qcode;
      b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);pressedKeys.add(key.qcode);post('key',{qcode:key.qcode,down:true});};
      const up=()=>{if(pressedKeys.delete(key.qcode)) post('key',{qcode:key.qcode,down:false});};
      b.onpointerup=up;b.onpointercancel=up;b.onlostpointercapture=up;
      b.onkeydown=e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat) {pressedKeys.add(key.qcode);post('key',{qcode:key.qcode,down:true});}};b.onkeyup=up;
      $('keys').append(b);
    }
    $('profileWarning').textContent=device&&!profile?t('Profile metadata unavailable; set mirage.sourcePath for shape and keys.','缺少 Profile 元数据；设置 mirage.sourcePath 可启用屏幕形状及按键。'):'';
    $('connection').textContent=m.url?t('Connecting…','正在连接…'):m.reason??t('Disconnected','未连接');
    if(m.url) {
      const activeGeneration=generation;
      rfb=new Rfb(m.url,canvas,m.fps,state=>{
        if(activeGeneration!==generation) return;
        $('connection').textContent=state==='connected'?t('Connected','已连接'):state==='disconnected'?t('Disconnected','已断开'):state;
        if(state==='disconnected') post('disconnected');
      },fit,()=>{if(activeGeneration===generation)post('frame',{width:canvas.width,height:canvas.height});});
    }
    fit();
  }
  if(m.type==='capture'&&m.generation===generation&&rfb) {
    post('screenshot',{request:m.request,png:canvas.toDataURL('image/png')});
  }
};
window.addEventListener('beforeunload',()=>{release();rfb?.dispose();});
vscode.postMessage({type:'ready',origin:window.location.origin});
