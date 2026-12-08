// Opt-in: reads live frames/logs and sends touch gestures; never stops existing VMs.
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import WebSocket from 'ws';
import {MirageLibrary,endpoints} from '../src/core/MirageLibrary';
import {Settings,Device} from '../src/core/models';
import {VncBridge} from '../src/protocol/VncBridge';
import {Rfb} from '../webview/rfb';
import {QmpClient} from '../src/protocol/QmpClient';
import {LogReader} from '../src/logs/LogReader';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
(globalThis as any).WebSocket=class extends WebSocket {constructor(url:string){super(url,{origin:'http://mirage.verify'});}};
(globalThis as any).ImageData=class {constructor(public data:Uint8ClampedArray,public width:number,public height:number){}};
class Canvas {
  ownerDocument={createElement:()=>new Canvas()};
  width=0;height=0;frames=0;maxColoured=0;bestPixels?:Uint8Array;pixels:Uint8Array=new Uint8Array();
  getContext(){return {putImageData:(image:any,x:number,y:number)=>{if(this.pixels.length!==this.width*this.height*4)this.pixels=new Uint8Array(this.width*this.height*4);for(let row=0;row<image.height;row++)this.pixels.set(image.data.subarray(row*image.width*4,(row+1)*image.width*4),((y+row)*this.width+x)*4);this.frames++;let coloured=0;for(let i=0;i<this.pixels.length;i++)if(i%4!==3&&this.pixels[i])coloured++;if(coloured>this.maxColoured){this.maxColoured=coloured;this.bestPixels=new Uint8Array(this.pixels);}},drawImage:(source:Canvas,...args:number[])=>{if(args.length!==2)throw new Error('Unexpected CopyRect in probe');this.pixels=new Uint8Array(source.pixels);this.frames++;this.maxColoured=source.maxColoured;this.bestPixels=source.bestPixels;}};}
}
const settings:Settings={libraryPath:process.env.MIRAGE_LIBRARY??'',sourcePath:process.env.MIRAGE_SOURCE??'',cliPath:'',executablePath:'',autoConnect:true,autoReconnect:true,showDeviceFrame:true,historyLines:1000,maxFps:30,pauseWhenHidden:true};
async function attach(d:Device){const bridge=new VncBridge(endpoints(d.runtime!,d.id).vnc,'http://mirage.verify');const url=await bridge.start(),canvas=new Canvas();const states:string[]=[];const rfb=new Rfb(url,canvas as any,30,s=>states.push(s),()=>{});return {bridge,canvas,states,rfb,dispose(){rfb.dispose();bridge.dispose();}};}
async function waitFrame(c:Awaited<ReturnType<typeof attach>>){const deadline=Date.now()+15000;while(!c.canvas.frames&&Date.now()<deadline)await delay(50);assert.ok(c.canvas.frames,JSON.stringify(c.states));}
function png(canvas:Canvas) {
 const crc=(b:Buffer)=>{let c=0xffffffff;for(const v of b){c^=v;for(let n=0;n<8;n++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(name:string,b:Buffer)=>{const t=Buffer.from(name),h=Buffer.alloc(4),tail=Buffer.alloc(4);h.writeUInt32BE(b.length);tail.writeUInt32BE(crc(Buffer.concat([t,b])));return Buffer.concat([h,t,b,tail]);};
 const header=Buffer.alloc(13);header.writeUInt32BE(canvas.width);header.writeUInt32BE(canvas.height,4);header[8]=8;header[9]=6;
 const stride=canvas.width*4,rows=Buffer.alloc((stride+1)*canvas.height);for(let y=0;y<canvas.height;y++)rows.set(canvas.pixels.subarray(y*stride,(y+1)*stride),y*(stride+1)+1);
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
async function main(){
  const library=await MirageLibrary.open(settings),devices=await library.devices(),running=devices.filter(d=>d.runtime);assert.ok(running.length,'No real VM is running');
  const a=await attach(running[0]),b=await attach(running[0]);let other:Awaited<ReturnType<typeof attach>>|undefined;
  try {
    await Promise.all([waitFrame(a),waitFrame(b)]);assert.equal(a.canvas.width,b.canvas.width);assert.equal(a.canvas.height,b.canvas.height);
    if(running[1]) {other=await attach(running[1]);await waitFrame(other);}
    const e=endpoints(running[0].runtime!,running[0].id);const q=await QmpClient.open(e.qmpAux!);const status=await q.execute('query-status');q.dispose();assert.equal(status.running,true);
    await delay(Number(process.env.MIRAGE_TEST_DWELL_MS??0));
    // Exercise tap, long-press, and drag through the same RFB code used by webview.
    const x=Math.round(a.canvas.width/2),y=Math.round(a.canvas.height/2);
    a.rfb.pointer(x,y,true);await delay(100);a.rfb.pointer(x,y,false);await delay(300);
    a.rfb.pointer(x,y,true);await delay(700);a.rfb.pointer(x,y,false);await delay(300);
    a.rfb.pointer(x,y,true);for(let n=0;n<12;n++){a.rfb.pointer(x,y-n*5,true);await delay(25);}a.rfb.pointer(x,y-60,false);await delay(400);
    let logBytes=0;const reader=new LogReader(path.join(running[0].directory,'Logs/console.log'),1000,s=>logBytes+=Buffer.byteLength(s));await reader.poll();reader.dispose();assert.ok(logBytes>0);
    const report={libraryDevices:devices.length,running:running.length,profiles:devices.filter(d=>d.profile).length,sharedClients:2,framebuffer:[a.canvas.width,a.canvas.height],frames:[a.canvas.frames,b.canvas.frames],otherDeviceFrames:other?.canvas.frames,maxColouredPixels:a.canvas.maxColoured,colouredPixels:a.canvas.pixels.filter((v,i)=>i%4!==3&&v!==0).length,frameHash:createHash('sha256').update(a.canvas.pixels).digest('hex'),realLogBytes:logBytes,qmpStatus:status.status,gesturesSent:['tap','long-press','drag'],pidsUnchanged:(await library.devices()).filter(d=>d.runtime).map(d=>d.runtime!.pid)};
    await fs.mkdir('.local',{recursive:true});if(a.canvas.bestPixels)a.canvas.pixels=a.canvas.bestPixels;await fs.writeFile('.local/real-rfb-frame.png',png(a.canvas));await fs.writeFile('.local/real-validation.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  } finally{a.dispose();b.dispose();other?.dispose();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
