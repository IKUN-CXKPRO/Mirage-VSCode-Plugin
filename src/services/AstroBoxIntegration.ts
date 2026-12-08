import * as vscode from 'vscode';
import {basename} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {AstroBoxClient,AstroBoxTask,AstroBoxApiError,astroBoxOrigin} from './AstroBoxClient';

export class AstroBoxIntegration implements vscode.Disposable {
  private client?:AstroBoxClient;private operations=new Set<AbortController>();private installing=false;private disposed=false;
  private output=vscode.window.createOutputChannel('Mirage: AstroBox');
  constructor(private context:vscode.ExtensionContext){}
  private api():AstroBoxClient {
    const origin=vscode.workspace.getConfiguration('mirage').get<string>('astrobox.apiUrl','http://127.0.0.1:10721');
    if(this.client?.origin!==astroBoxOrigin(origin))this.client=undefined;
    return this.client??=new AstroBoxClient(origin,this.context.secrets,()=>{
      void vscode.window.showInformationMessage(vscode.l10n.t('Approve the “Mirage for VS Code” pairing request in AstroBox to continue.'));
    });
  }
  private async progress<T>(title:string,work:(client:AstroBoxClient,signal:AbortSignal,progress:vscode.Progress<{message?:string;increment?:number}>)=>Promise<T>):Promise<T|undefined> {
    if(this.disposed)return;
    const abort=new AbortController();this.operations.add(abort);
    try{return await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title,cancellable:true},async(progress,token)=>{
      const subscription=token.onCancellationRequested(()=>abort.abort());
      try{return await work(this.api(),abort.signal,progress);}finally{subscription.dispose();}
    });}catch(e){if(!abort.signal.aborted)throw e;}finally{this.operations.delete(abort);}
  }
  async connect() {
    await this.progress(vscode.l10n.t('Connect to AstroBox'),async(client,signal,progress)=>{
      progress.report({message:vscode.l10n.t('Waiting for AstroBox authorization…')});
      const devices=await client.devices(signal);
      void vscode.window.showInformationMessage(vscode.l10n.t('AstroBox connected: {0} connected device(s).',devices.filter(d=>d.connectionState==='connected').length));
    });
  }
  async install(uri?:vscode.Uri) {
    if(this.installing)throw new Error(vscode.l10n.t('An AstroBox install is already being tracked.'));
    this.installing=true;
    try{
    let file=uri&&typeof uri.scheme==='string'&&typeof uri.fsPath==='string'?uri:undefined;
    if(!file){const files=await vscode.window.showOpenDialog({canSelectMany:false,canSelectFolders:false,openLabel:vscode.l10n.t('Install via AstroBox'),filters:{'AstroBox resources':['rpk','face','bin','zip','abp','crpack','mwz'],'All files':['*']}});file=files?.[0];}
    if(!file)return;
    if(file.scheme!=='file')throw new Error(vscode.l10n.t('AstroBox installation requires a local file. Download remote files to this computer first.'));
    await this.progress(vscode.l10n.t('AstroBox: {0}',basename(file.fsPath)),async(client,signal,progress)=>{
      const devices=(await client.devices(signal)).filter(d=>d.connectionState==='connected');
      if(!devices.length)throw new Error(vscode.l10n.t('Connect the target device in AstroBox first.'));
      const cancellation=new vscode.CancellationTokenSource();const cancel=()=>cancellation.cancel();signal.addEventListener('abort',cancel,{once:true});
      if(signal.aborted)cancellation.cancel();
      let target;try{target=await vscode.window.showQuickPick(devices.map(d=>({label:d.name,description:d.deviceId,device:d})),{title:vscode.l10n.t('Choose the AstroBox install target'),placeHolder:vscode.l10n.t('AstroBox devices are independent of the Mirage view selection.')},cancellation.token);}finally{signal.removeEventListener('abort',cancel);cancellation.dispose();}
      if(!target)return;
      signal.throwIfAborted();
      // Snapshot the explicit AstroBox device ID; Mirage selection changes never retarget an install.
      const deviceId=target.device.deviceId;
      if(!(await client.devices(signal)).some(d=>d.deviceId===deviceId&&d.connectionState==='connected'))throw new Error(vscode.l10n.t('The selected AstroBox device disconnected.'));
      progress.report({message:vscode.l10n.t('Uploading to AstroBox…')});
      const uploadId=await client.upload(file!.fsPath,signal);let task:AstroBoxTask;let submitted=false;
      try {signal.throwIfAborted();submitted=true;task=await client.install(deviceId,uploadId,signal);}
      catch(e){
        // Do not retry mutations: a lost queue response can leave a live task on the server.
        this.output.appendLine(vscode.l10n.t('Install submission failed or its result is unknown. Check the AstroBox queue before retrying.'));
        if(!submitted||(e instanceof AstroBoxApiError&&[400,403,404,409,413,415,422].includes(e.status)))await client.removeUpload(uploadId).catch(()=>{});
        // An ambiguous response must not delete an upload possibly owned by a queued task.
        throw e;
      }
      this.output.appendLine(`${basename(file!.fsPath)} → ${target.label} (${deviceId}) · ${task.taskId}`);
      const deadline=Date.now()+10*60*1000;let last='';let previousProgress=0;
      try{
        while(Date.now()<deadline){
          signal.throwIfAborted();
          const current=await client.task(task.taskId,signal);
          if(current.deviceId!==deviceId)throw new Error('AstroBox task device mismatch');
          const percent=Number.isFinite(current.progress)?Math.round(Math.max(0,Math.min(1,current.progress))*100):0;
          const message=`${this.taskStatus(current.status)} · ${percent}%${current.progressDesc?' · '+current.progressDesc:''}`;
          progress.report({message,increment:Math.max(0,percent-previousProgress)});previousProgress=Math.max(previousProgress,percent);
          if(message!==last){this.output.appendLine(message);last=message;}
          if(current.resultUnknown)throw new Error(vscode.l10n.t('AstroBox cannot confirm the install result. Check the device before retrying.'));
          if(current.status==='succeeded'){void vscode.window.showInformationMessage(vscode.l10n.t('Installed {0} on {1}.',basename(file!.fsPath),target.label));return;}
          if(['failed','canceled','cancelled'].includes(current.status))throw new Error(current.errorDetail??current.progressDesc??current.errorCode??current.status);
          await sleep(1000,undefined,{signal});
        }
        throw new Error(vscode.l10n.t('Stopped tracking after 10 minutes. Check AstroBox for the install result.'));
      }finally{
        if(signal.aborted&&!this.disposed){const message=vscode.l10n.t('Tracking stopped. The queued task continues in AstroBox.');this.output.appendLine(message);void vscode.window.showInformationMessage(message);}
      }
    });}finally{this.installing=false;}
  }
  async showQueue() {
    await this.progress(vscode.l10n.t('AstroBox install queue'),async(client,signal)=>{
      const queue=await client.queue(signal);
      this.output.appendLine(vscode.l10n.t('AstroBox install queue'));
      for(const device of queue.devices??[]) {
        this.output.appendLine(`${device.deviceId}: ${this.taskStatus(device.status)}`);
        for(const task of device.items??[])this.output.appendLine(`  ${task.taskId}: ${this.taskStatus(task.status)} · ${task.progressDesc??''}`);
      }
      this.output.show(true);
    });
  }
  private taskStatus(status:string){const labels:Record<string,string>={queued:vscode.l10n.t('Waiting'),pending:vscode.l10n.t('Waiting'),running:vscode.l10n.t('Installing'),succeeded:vscode.l10n.t('Completed'),failed:vscode.l10n.t('Failed'),canceled:vscode.l10n.t('Canceled'),cancelled:vscode.l10n.t('Canceled'),paused:vscode.l10n.t('Paused'),idle:vscode.l10n.t('Idle')};return labels[status]??status;}
  dispose(){this.disposed=true;for(const op of this.operations)op.abort();this.operations.clear();this.output.dispose();}
}
