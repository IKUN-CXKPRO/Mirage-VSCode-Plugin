import * as vscode from 'vscode';
import {DeviceManager} from './core/DeviceManager';
import {Settings} from './core/models';
import {LogManager} from './logs/LogManager';
import {AstroBoxIntegration} from './services/AstroBoxIntegration';
import {DeviceControl} from './services/DeviceControl';
import {SimulatorViewProvider} from './views/SimulatorViewProvider';
let manager:DeviceManager|undefined;
export async function activate(context:vscode.ExtensionContext) {
  const output=vscode.window.createOutputChannel('Mirage',{log:true});context.subscriptions.push(output);
  const report=(e:unknown)=>{const text=e instanceof Error?e.message:String(e);output.error(text);void vscode.window.showErrorMessage(`Mirage: ${text}`);};
  const settings=():Settings=>{
    const c=vscode.workspace.getConfiguration('mirage');
    return {libraryPath:c.get('libraryPath',''),cliPath:c.get('cliPath',''),sourcePath:c.get('sourcePath',''),executablePath:c.get('executablePath',''),autoConnect:c.get('autoConnect',true),autoReconnect:c.get('autoReconnect',true),showDeviceFrame:c.get('showDeviceFrame',true),historyLines:c.get('log.historyLines',1000),maxFps:c.get('display.maxFps',30),pauseWhenHidden:c.get('display.pauseWhenHidden',true)};
  };
  const devices=manager=new DeviceManager(settings,report,context.globalState.get<string>('device'));
  const logs=new LogManager(()=>settings().historyLines,e=>output.warn(String(e)));
  const control=new DeviceControl(devices,settings);
  const astrobox=new AstroBoxIntegration(context);context.subscriptions.push(astrobox);
  const help=async()=>{await vscode.window.showInformationMessage(vscode.l10n.t('Right-click the Mirage view title and choose Move View → Secondary Side Bar, or drag the Mirage icon into the right sidebar. The editor remembers your layout.'));};
  const pick=async()=>{const items=devices.devices.map(d=>({label:d.name,description:`${d.profileID} · ${d.firmwareVersion} · ${d.state}`,detail:d.id,id:d.id}));const selected=await vscode.window.showQuickPick(items,{placeHolder:vscode.l10n.t('Select Mirage device')});if(selected)devices.select(selected.id);};
  let view:SimulatorViewProvider;
  const action=async(name:string,id?:string)=>{
    if(name==='refresh'){await devices.refresh(true);return;}
    if(name==='settings'){await vscode.commands.executeCommand('workbench.action.openSettings','@ext:ikun-cxkpro.mirage-vscode');return;}
    if(name==='help'){await help();return;}
    if(name==='astrobox'){await astrobox.install();return;}
    if(!devices.current) {await pick();if(!devices.current)return;}
    const selected=id??devices.selected!;
    if(['start','stop','restart'].includes(name)) {
      await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:`Mirage: ${name}`},()=>control.run(name as 'start'|'stop'|'restart',selected));return;
    }
    if(name==='reconnect'){await view.reconnect();return;}
    if(name==='screenshot'){await view.capture();return;}
    if(name==='logs'){const d=devices.devices.find(d=>d.id===selected);if(d)await logs.show(d);return;}
  };
  view=new SimulatorViewProvider(context,devices,settings,action,report);
  context.subscriptions.push(view,logs,vscode.window.registerWebviewViewProvider('mirage.simulator',view,{webviewOptions:{retainContextWhenHidden:true}}));
  const commands:Record<string,(...args:any[])=>unknown>={
    showSimulator:async()=>{await vscode.commands.executeCommand('mirage.simulator.focus');if(!context.globalState.get('layoutHelp')){await help();await context.globalState.update('layoutHelp',true);}},
    refreshDevices:()=>action('refresh'),selectDevice:pick,startDevice:()=>action('start'),stopDevice:()=>action('stop'),restartDevice:()=>action('restart'),reconnectDevice:()=>action('reconnect'),captureScreenshot:()=>action('screenshot'),showDeviceLogs:()=>action('logs'),
    openLogDirectory:async()=>{if(devices.current)await vscode.commands.executeCommand('revealFileInOS',vscode.Uri.joinPath(vscode.Uri.file(devices.current.directory),'Logs'));},
    connectAstroBox:()=>astrobox.connect(),installViaAstroBox:(uri?:vscode.Uri)=>astrobox.install(uri),showAstroBoxQueue:()=>astrobox.showQueue(),
    openSettings:()=>action('settings'),layoutHelp:help,pauseLogs:()=>logs.pause(),clearLogs:()=>logs.clear(),openLogFile:()=>logs.open()
  };
  for(const [name,handler]of Object.entries(commands))context.subscriptions.push(vscode.commands.registerCommand(`mirage.${name}`,async(...args:any[])=>{try{return await handler(...args);}catch(e){report(e);}}));
  const status=vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left,20);status.command='mirage.showSimulator';context.subscriptions.push(status);status.show();
  devices.on('change',()=>{logs.update(devices.devices);const d=devices.current;status.text=d?`$(device-mobile) Mirage: ${d.name} · ${d.state}`:'$(device-mobile) Mirage';status.tooltip=vscode.l10n.t('Show Mirage simulator');void context.globalState.update('device',devices.selected);});
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e=>{if(['libraryPath','cliPath','sourcePath','executablePath','autoConnect','autoReconnect','showDeviceFrame','log','display'].some(key=>e.affectsConfiguration('mirage.'+key)))void devices.refresh(true).then(()=>view.reconnect());}));
  await devices.start();output.info(`Mirage Library: ${devices.library?.root}; ${devices.devices.length} devices discovered`);
  return {manager:devices,logs,view,astrobox};
}
export async function deactivate(){await manager?.dispose();manager=undefined;}
