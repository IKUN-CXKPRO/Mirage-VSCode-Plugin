import * as vscode from 'vscode';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {Device} from '../core/models';
import {LogReader} from './LogReader';
interface Channel {reader:LogReader;channel:vscode.OutputChannel;deviceID:string;file:string;label:string}
export class LogManager {
  private channels=new Map<string,Channel>();private selected?:Channel;private timer:NodeJS.Timeout;private busy=false;private disposed=false;
  private devices:Device[]=[];
  constructor(private historyLines:()=>number,private report:(e:unknown)=>void) {
    this.timer=setInterval(()=>void this.poll(),200);
  }
  update(devices:Device[]) {
    this.devices=devices;
    for(const [key,c] of this.channels) if(!devices.some(d=>d.id===c.deviceID)) {c.reader.dispose();c.channel.dispose();this.channels.delete(key);if(this.selected===c)this.selected=undefined;}
  }
  private async poll() {
    if(this.busy||this.disposed)return;this.busy=true;
    try {
      // Discover newly created UART sources without a fixed UART count.
      for(const d of this.devices) for(const name of await fs.readdir(path.join(d.directory,'Logs')).catch(()=>[])) {
        if(!name.endsWith('.log')) continue;this.channel(d,path.join(d.directory,'Logs',name),name);
      }
      for(const c of this.channels.values()) await c.reader.poll();
    } finally {this.busy=false;}
  }
  private channel(d:Device,file:string,label:string) {
    let c=this.channels.get(file);if(c)return c;
    const channel=vscode.window.createOutputChannel(`Mirage: ${d.name} (${d.id.slice(0,8)}) - ${label}`);
    const reader=new LogReader(file,this.historyLines(),text=>channel.append(text),this.report);
    c={reader,channel,deviceID:d.id,file,label};if(this.disposed){reader.dispose();channel.dispose();return c;}this.channels.set(file,c);return c;
  }
  async show(d:Device) {
    const base=path.join(d.directory,'Logs');
    const names=(await fs.readdir(base).catch(()=>[])).filter(n=>n.endsWith('.log'));
    const previous=(await fs.readdir(path.join(base,'Previous Boot')).catch(()=>[])).filter(n=>n.endsWith('.log')).map(n=>path.join('Previous Boot',n));
    const items=[...names,...previous];
    if(!items.length) {void vscode.window.showInformationMessage(vscode.l10n.t('No log files for this device.'));return;}
    const chosen=await vscode.window.showQuickPick(items,{placeHolder:vscode.l10n.t('Select log source')});
    if(!chosen)return;const c=this.channel(d,path.join(base,chosen),chosen);this.selected=c;await c.reader.poll();c.channel.show(true);
  }
  pause() {if(this.selected){this.selected.reader.paused=!this.selected.reader.paused;void vscode.window.showInformationMessage(vscode.l10n.t(this.selected.reader.paused?'Log output paused.':'Log output resumed.'));}}
  async clear() {if(this.selected){await this.selected.reader.clear();this.selected.channel.clear();}}
  async open() {if(this.selected)await vscode.window.showTextDocument(vscode.Uri.file(this.selected.file),{preview:true});}
  dispose() {this.disposed=true;clearInterval(this.timer);for(const c of this.channels.values()){c.reader.dispose();c.channel.dispose();}this.channels.clear();}
}
