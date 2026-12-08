import * as vscode from 'vscode';
import {randomBytes} from 'node:crypto';
import * as fs from 'node:fs/promises';
import {DeviceManager} from '../core/DeviceManager';
import {Settings,Device} from '../core/models';
import {endpoints} from '../core/MirageLibrary';
import {VncBridge} from '../protocol/VncBridge';
import {configuredAstroBoxOrigin,DEFAULT_ASTROBOX_API_URL} from '../services/AstroBoxClient';
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export class SimulatorViewProvider implements vscode.WebviewViewProvider,vscode.Disposable {
  private view?:vscode.WebviewView;private bridge?:VncBridge;private generation='';private signature='';
  private origin='';private ready=false;private displayID?:string;private reconnectAt=0;private failures=0;private disposed=false;
  lastFrame?:{width:number;height:number};private manualConnect=false;private screenshot?:{request:string;uri:vscode.Uri;generation:string};
  private updates:Promise<void>=Promise.resolve();
  private listener=()=>void this.update().catch(this.report);
  constructor(private context:vscode.ExtensionContext,private manager:DeviceManager,private settings:()=>Settings,private action:(name:string,id?:string)=>Promise<void>,private report:(e:unknown)=>void) {manager.on('change',this.listener);context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e=>{if(e.affectsConfiguration('mirage.astrobox.apiUrl'))this.sendAstroBoxPort();}));}
  resolveWebviewView(view:vscode.WebviewView) {
    this.view=view;this.ready=false;this.signature='';
    view.webview.options={enableScripts:true,localResourceRoots:[vscode.Uri.joinPath(this.context.extensionUri,'out')]};
    view.webview.html=this.html(view.webview);
    view.webview.onDidReceiveMessage(m=>void this.receive(m).catch(this.report),undefined,this.context.subscriptions);
    view.onDidChangeVisibility(()=>void this.update(),undefined,this.context.subscriptions);
    view.onDidDispose(()=>{this.ready=false;void this.detach();this.view=undefined;},undefined,this.context.subscriptions);
  }
  private publicDevice(d:Device) {return {id:d.id,name:d.name,profileID:d.profileID,profile:d.profile,firmwareVersion:d.firmwareVersion,state:d.state};}
  private async detach() {
    const old=this.displayID;
    if(this.bridge&&this.view) {void this.view.webview.postMessage({type:'release'});await new Promise(r=>setTimeout(r,30));}
    this.lastFrame=undefined;
    this.generation=randomBytes(16).toString('hex');this.bridge?.dispose();this.bridge=undefined;this.signature='';this.displayID=undefined;this.screenshot=undefined;
    if(old)await this.manager.sessions.get(old)?.releaseInputs();
  }
  async reconnect() {this.manualConnect=true;this.reconnectAt=0;this.failures=0;this.signature='';await this.update();}
  update():Promise<void> {const operation=this.updates.catch(()=>{}).then(()=>this.doUpdate());this.updates=operation;return operation;}
  private async doUpdate() {
    if(!this.ready||!this.view||this.disposed)return;
    const view=this.view,d=this.manager.current,s=this.settings();
    void view.webview.postMessage({type:'devices',devices:this.manager.devices.map(d=>this.publicDevice(d)),selected:this.manager.selected});
    if(!view.visible&&s.pauseWhenHidden) {await this.detach();return;}
    const connect=!!d?.runtime&&(s.autoConnect||this.manualConnect);
    const signature=JSON.stringify([d?.id,d?.runtime,s.showDeviceFrame,s.maxFps,connect]);
    if(this.signature===signature)return;
    if(Date.now()<this.reconnectAt)return;
    await this.detach();
    if(this.disposed||this.view!==view)return;
    this.signature=signature;this.displayID=d?.id;
    const generation=this.generation;
    let url:string|undefined;
    if(connect&&d?.runtime) {
      try {
        const bridge=new VncBridge(endpoints(d.runtime,d.id).vnc,this.origin);
        this.bridge=bridge;url=await bridge.start();
        if(this.generation!==generation){bridge.dispose();return;}
      }catch(e){this.signature='';this.report(e);this.reconnectAt=Date.now()+3000;}
    }
    if(this.generation!==generation)return;
    void view.webview.postMessage({type:'connect',generation,url,device:d?this.publicDevice(d):undefined,frame:s.showDeviceFrame,fps:s.maxFps,windows:process.platform==='win32',reason:d?.state==='running'?vscode.l10n.t('Select Reconnect to connect.'):d?.state==='unknown'?vscode.l10n.t('Process identity could not be verified.'):vscode.l10n.t('Device stopped')});
  }
  async capture() {
    if(!this.view?.visible||!this.bridge||!this.manager.current)throw new Error(vscode.l10n.t('Open and connect the simulator before capturing a screenshot.'));
    const generation=this.generation;
    const uri=await vscode.window.showSaveDialog({filters:{PNG:['png']},defaultUri:vscode.Uri.file('Mirage-screenshot.png')});
    if(!uri||generation!==this.generation)return;
    const request=randomBytes(16).toString('hex');this.screenshot={request,uri,generation};
    void this.view.webview.postMessage({type:'capture',request,generation});
  }
  private astroBoxPort():string {
    try{const url=new URL(configuredAstroBoxOrigin(vscode.workspace.getConfiguration('mirage').get('astrobox.apiUrl')));return url.port||(url.protocol==='https:'?'443':'80');}catch{return new URL(DEFAULT_ASTROBOX_API_URL).port;}
  }
  private sendAstroBoxPort(error?:string,saved=false){void this.view?.webview.postMessage({type:'astroboxPort',port:this.astroBoxPort(),error,saved});}
  private async saveAstroBoxPort(port:unknown){
    try{
      if(typeof port!=='number'||!Number.isInteger(port)||port<1||port>65535)throw new Error(vscode.l10n.t('Enter a port between 1 and 65535.'));
      const config=vscode.workspace.getConfiguration('mirage');
      const url=new URL(configuredAstroBoxOrigin(config.get('astrobox.apiUrl')));url.port=String(port);
      await config.update('astrobox.apiUrl',url.origin,vscode.ConfigurationTarget.Global);
      this.sendAstroBoxPort(undefined,true);
    }catch(e){this.sendAstroBoxPort(e instanceof Error?e.message:String(e),true);}
  }
  private async receive(m:any) {
    if(!m||typeof m.type!=='string')return;
    if(m.type==='setAstroBoxPort'){await this.saveAstroBoxPort(m.port);return;}
    if(m.type==='ready'){if(typeof m.origin!=='string'||m.origin.length>512)return;this.origin=m.origin;this.ready=true;this.sendAstroBoxPort();await this.update();return;}
    if(m.type==='select'){if(typeof m.id==='string'){this.manualConnect=false;this.manager.select(m.id);}return;}
    if(m.type==='action'&&['refresh','settings','help','astrobox'].includes(m.action)){await this.action(m.action);return;}
    if(m.generation!==this.generation||m.id!==this.displayID||m.id!==this.manager.selected)return;
    const session=this.manager.sessions.get(m.id);if(!session)return;
    if(m.type==='frame'&&Number.isInteger(m.width)&&Number.isInteger(m.height)){this.lastFrame={width:m.width,height:m.height};this.failures=0;}
    if(m.type==='disconnected') {
      this.failures++;this.bridge?.dispose();this.bridge=undefined;
      await session.releaseInputs();
      if(this.settings().autoReconnect){this.signature='';this.reconnectAt=Date.now()+Math.min(15000,500*2**Math.min(this.failures,5));}
    }
    if(m.type==='touch'&&process.platform==='win32') {
      const valid=[m.x,m.y,m.width,m.height].every(Number.isFinite)&&m.width>0&&m.height>0&&m.width*m.height<=4*1024*1024&&m.x>=0&&m.y>=0&&m.x<m.width&&m.y<m.height&&typeof m.down==='boolean';
      if(valid)await session.touch(m.x,m.y,m.down,m.width,m.height);
    }
    if(m.type==='key'&&typeof m.qcode==='string'&&typeof m.down==='boolean')await session.key(m.qcode,m.down);
    if(m.type==='action'&&['start','stop','restart','reconnect','screenshot','logs'].includes(m.action))await this.action(m.action,m.id);
    if(m.type==='screenshot'&&this.screenshot&&this.screenshot.request===m.request&&this.screenshot.generation===this.generation) {
      const target=this.screenshot;this.screenshot=undefined;
      if(typeof m.png!=='string'||m.png.length>32*1024*1024||!m.png.startsWith('data:image/png;base64,'))throw new Error('Invalid screenshot');
      const data=Buffer.from(m.png.slice(22),'base64');if(!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('Invalid PNG');
      await vscode.workspace.fs.writeFile(target.uri,data);void vscode.window.showInformationMessage(vscode.l10n.t('Screenshot saved: {0}',target.uri.fsPath));
    }
  }
  private html(webview:vscode.Webview) {
    const uri=(name:string)=>webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri,'out',name)).toString();
    const nonce=randomBytes(24).toString('base64');
    const zh=vscode.env.language.startsWith('zh'),t=(en:string,cn:string)=>zh?cn:en;
    const button=(action:string,en:string,cn:string)=>`<button data-action="${action}" title="${t(en,cn)}">${t(en,cn)}</button>`;
    return `<!DOCTYPE html><html lang="${escape(vscode.env.language)}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src ws://127.0.0.1:*;"><link rel="stylesheet" href="${uri('style.css')}"></head><body><header><select id="devices" aria-label="${t('Device','设备')}"></select>${button('refresh','Refresh','刷新')}</header><div id="details"></div><div id="connection" role="status"></div><div id="stage"><div id="shell"><canvas id="screen" hidden tabindex="0" aria-label="${t('Device touchscreen','设备触屏')}"></canvas></div></div><div id="profileWarning"></div><div id="keys" role="toolbar" aria-label="${t('Hardware keys','硬件按键')}"></div><div class="astrobox-port"><label for="astroboxPort">${t('AstroBox API port:','AstroBox API端口:')}</label><input id="astroboxPort" type="number" inputmode="numeric" min="1" max="65535" step="1" data-default-port="${new URL(DEFAULT_ASTROBOX_API_URL).port}" value="${escape(this.astroBoxPort())}" title="${t('Press Enter or leave the field to save','按回车或移开焦点保存')}" aria-describedby="astroboxPortError"></div><div id="astroboxPortError" role="status" hidden></div><footer class="toolbar">${button('start','Start','启动')}${button('stop','Stop','停止')}${button('restart','Restart','重启')}${button('reconnect','Reconnect','重连')}${button('screenshot','Capture','截图')}${button('logs','Logs','日志')}${button('astrobox','Install','安装')}${button('zoomOut','−','−')}${button('zoomIn','+','+')}${button('help','Layout','布局')}</footer><script nonce="${nonce}" src="${uri('webview.js')}"></script></body></html>`;
  }
  dispose(){this.disposed=true;this.manager.off('change',this.listener);void this.detach();}
}
