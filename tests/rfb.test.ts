import {test} from 'node:test';
import * as assert from 'node:assert/strict';
import WebSocket,{WebSocketServer} from 'ws';
import {Rfb} from '../webview/rfb';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
class Surface {
  private w=1;private h=1;pixels=new Uint8ClampedArray(4);presents=0;rectangles=0;
  ownerDocument={createElement:()=>new Surface()};
  get width(){return this.w;}set width(w:number){this.w=w;this.pixels=new Uint8ClampedArray(this.w*this.h*4);}
  get height(){return this.h;}set height(h:number){this.h=h;this.pixels=new Uint8ClampedArray(this.w*this.h*4);}
  getContext(){return {
    putImageData:(image:any,x:number,y:number)=>{this.rectangles++;for(let row=0;row<image.height;row++)this.pixels.set(image.data.subarray(row*image.width*4,(row+1)*image.width*4),((y+row)*this.width+x)*4);},
    drawImage:(source:Surface,...args:number[])=>{
      this.presents++;const snapshot=new Uint8ClampedArray(source.pixels);
      const [sx,sy,w,h,dx,dy]=args.length===2?[0,0,source.width,source.height,...args]:args;
      for(let row=0;row<h;row++)this.pixels.set(snapshot.subarray(((sy+row)*source.width+sx)*4,((sy+row)*source.width+sx+w)*4),((dy+row)*this.width+dx)*4);
    }
  };}
}
function rect(x:number,y:number,w:number,h:number,encoding=0){const b=Buffer.alloc(12);b.writeUInt16BE(x);b.writeUInt16BE(y,2);b.writeUInt16BE(w,4);b.writeUInt16BE(h,6);b.writeInt32BE(encoding,8);return b;}
function rgba(w:number,h:number,value:number){const b=Buffer.alloc(w*h*4);for(let i=0;i<b.length;i+=4){b[i]=value;b[i+1]=value;b[i+2]=value;}return b;}
function frame(...rects:Buffer[]){const b=Buffer.alloc(4);b.writeUInt16BE(rects.length,2);return Buffer.concat([b,...rects]);}
async function fixture() {
  (globalThis as any).WebSocket=WebSocket;
  (globalThis as any).ImageData=class{constructor(public data:Uint8ClampedArray,public width:number,public height:number){}};
  const server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise<void>(r=>server.on('listening',r));
  let peer:WebSocket;let requests=0;let buffer=Buffer.alloc(0),phase=0;
  server.on('connection',ws=>{
    peer=ws;ws.send('RFB 003.008\n',{binary:true});
    ws.on('message',data=>{
      buffer=Buffer.concat([buffer,data as Buffer]);
      const sizes=[12,1,1,20,16];
      while(buffer.length>=(sizes[phase]??10)) {
        const n=sizes[phase]??10;buffer=buffer.subarray(n);
        if(phase===0)ws.send(Buffer.from([1,1]));
        if(phase===1)ws.send(Buffer.alloc(4));
        if(phase===2){const init=Buffer.alloc(24);init.writeUInt16BE(4);init.writeUInt16BE(2,2);ws.send(init);}
        if(phase>=5)requests++;phase++;
      }
    });
  });
  const canvas=new Surface(),states:string[]=[];const client=new Rfb(`ws://127.0.0.1:${(server.address() as any).port}`,canvas as any,120,s=>states.push(s),()=>{});
  const until=async(predicate:()=>boolean)=>{const end=Date.now()+3000;while(!predicate()&&Date.now()<end)await delay(2);assert.ok(predicate(),JSON.stringify(states));};
  await until(()=>requests===1);
  return {canvas,client,until,send:(b:Buffer)=>peer!.send(b),requests:()=>requests,async dispose(){client.dispose();for(const ws of server.clients)ws.terminate();await new Promise<void>(r=>server.close(()=>r()));}};
}
test('RFB presents a complete update once, including fragmented rectangle payloads',async()=>{
  const f=await fixture();
  try {
    f.send(frame(Buffer.concat([rect(0,0,4,2),rgba(4,2,20)])));await f.until(()=>f.canvas.presents===1);
    const previous=new Uint8ClampedArray(f.canvas.pixels);await f.until(()=>f.requests()>=2);
    const next=frame(Buffer.concat([rect(0,0,4,1),rgba(4,1,120)]),Buffer.concat([rect(0,1,4,1),rgba(4,1,120)]));
    // One row arrives; the second rectangle's data is split across WS messages.
    const firstRectEnd=4+12+16;f.send(next.subarray(0,firstRectEnd));await delay(30);
    assert.deepEqual(f.canvas.pixels,previous,'Visible image must stay on previous complete update');assert.equal(f.canvas.presents,1);
    f.send(next.subarray(firstRectEnd,next.length-3));await delay(30);assert.deepEqual(f.canvas.pixels,previous);
    f.send(next.subarray(-3));await f.until(()=>f.canvas.presents===2);
    assert.equal(f.canvas.rectangles,0,'No incremental rectangles may be written to visible canvas');
    for(let i=0;i<f.canvas.pixels.length;i++)assert.equal(f.canvas.pixels[i],i%4===3?255:120);
  }finally{await f.dispose();}
});
test('CopyRect reads staged changes in the same transaction; resize commits at the boundary',async()=>{
  const f=await fixture();
  try {
    const source=Buffer.alloc(4);source.writeUInt16BE(0);source.writeUInt16BE(0,2);
    f.send(frame(Buffer.concat([rect(0,0,2,2),rgba(2,2,80)]),Buffer.concat([rect(2,0,2,2,1),source])));
    await f.until(()=>f.canvas.presents===1);for(let i=0;i<f.canvas.pixels.length;i++)assert.equal(f.canvas.pixels[i],i%4===3?255:80);
    await f.until(()=>f.requests()>=2);
    const update=frame(rect(0,0,2,4,-223),Buffer.concat([rect(0,0,2,4),rgba(2,4,170)]));
    f.send(update.subarray(0,16));await delay(30);assert.equal(f.canvas.width,4);assert.equal(f.canvas.height,2);
    f.send(update.subarray(16));await f.until(()=>f.canvas.presents===2);assert.equal(f.canvas.width,2);assert.equal(f.canvas.height,4);
    for(let i=0;i<f.canvas.pixels.length;i++)assert.equal(f.canvas.pixels[i],i%4===3?255:170);
  }finally{await f.dispose();}
});
test('rapid fragmented updates never expose mixed generations',async()=>{
  const f=await fixture();
  try {
    let previousPresents=0;
    for(let generation=1;generation<=24;generation++) {
      await f.until(()=>f.requests()>=generation);
      const value=generation%2?45:210;
      const update=frame(Buffer.concat([rect(0,0,4,1),rgba(4,1,value)]),Buffer.concat([rect(0,1,4,1),rgba(4,1,value)]));
      f.send(update.subarray(0,32));await delay(3);assert.equal(f.canvas.presents,previousPresents);
      f.send(update.subarray(32));await f.until(()=>f.canvas.presents===previousPresents+1);
      for(let i=0;i<f.canvas.pixels.length;i++)assert.equal(f.canvas.pixels[i],i%4===3?255:value);
      previousPresents=f.canvas.presents;
    }
  }finally{await f.dispose();}
});
