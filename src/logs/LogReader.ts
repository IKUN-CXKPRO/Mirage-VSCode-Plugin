import * as fs from 'node:fs/promises';
import {StringDecoder} from 'node:string_decoder';
// Incremental ANSI sanitizer retains partial CSI/OSC sequences across file reads.
export class AnsiText {
  private mode:'text'|'esc'|'csi'|'osc'|'oscEsc'='text';
  write(s:string) {
    let out='';
    for(const c of s) {
      if(this.mode==='text') {if(c==='\x1b') this.mode='esc';else if(c==='\x9b') this.mode='csi';else out+=c;}
      else if(this.mode==='esc') this.mode=c==='['?'csi':c===']'?'osc':'text';
      else if(this.mode==='csi') {if(c>='@'&&c<='~') this.mode='text';}
      else if(this.mode==='osc') {if(c==='\x07') this.mode='text';else if(c==='\x1b') this.mode='oscEsc';}
      else this.mode=c==='\\'?'text':'osc';
    }
    return out;
  }
}
export class LogReader {
  private position=0;private identity='';private decoder=new StringDecoder('utf8');private ansi=new AnsiText();
  private busy=false;private disposed=false;private initialized=false;
  paused=false;
  constructor(public file:string,private historyLines:number,private emit:(text:string)=>void,private onError:(e:unknown)=>void=()=>{}) {}
  async poll() {
    if(this.busy||this.disposed||this.paused) return;this.busy=true;
    let handle:fs.FileHandle|undefined;
    try {
      handle=await fs.open(this.file,'r');const stat=await handle.stat();
      const identity=`${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
      if(identity!==this.identity||stat.size<this.position) {
        this.position=0;this.identity=identity;this.decoder=new StringDecoder('utf8');this.ansi=new AnsiText();
      }
      const initial=!this.initialized;
      if(initial) this.position=Math.max(0,stat.size-2*1024*1024);
      // At most 256 KiB per regular poll: backpressure stays on disk.
      const size=Math.min(stat.size-this.position,initial?2*1024*1024:256*1024);
      const buffer=Buffer.alloc(size);const {bytesRead}=await handle.read(buffer,0,size,this.position);
      this.position+=bytesRead;let text=this.ansi.write(this.decoder.write(buffer.subarray(0,bytesRead)));
      if(initial) {text=this.historyLines===0?'':text.split('\n').slice(-this.historyLines-1).join('\n');this.initialized=true;}
      if(text&&!this.disposed) this.emit(text);
    } catch(e:any) {if(e.code!=='ENOENT') this.onError(e);} finally {await handle?.close();this.busy=false;}
  }
  async clear() {
    // Clear display only; skip unread bytes without touching the VM's original file.
    while(this.busy) await new Promise(r=>setTimeout(r,5));
    const stat=await fs.stat(this.file).catch(()=>undefined);
    this.position=stat?.size??0;this.initialized=true;this.decoder=new StringDecoder('utf8');this.ansi=new AnsiText();
  }
  dispose() {this.disposed=true;}
}
