// Independent RFB 3.8 subset: shared, no-auth QEMU, Raw/CopyRect/DesktopSize.
// Only one update request is outstanding. Parsing consumes arbitrary WS chunk boundaries.
export class Rfb {
  private socket:WebSocket;
  private framebuffer:HTMLCanvasElement;
  private chunks:Uint8Array[]=[]; private offset=0; private available=0;
  private wake?:()=>void; private closed=false; private timer?:ReturnType<typeof setTimeout>;
  width=0; height=0;
  constructor(url:string,private canvas:HTMLCanvasElement,private fps:number,private onState:(s:string)=>void,private onResize:()=>void,private onFrame?:()=>void) {
    this.framebuffer=canvas.ownerDocument.createElement('canvas');
    this.socket=new WebSocket(url);this.socket.binaryType='arraybuffer';
    this.socket.onmessage=e=>{
      this.chunks.push(new Uint8Array(e.data));this.available+=e.data.byteLength;
      if(this.available>32*1024*1024) {this.dispose();return;}
      this.wake?.();this.wake=undefined;
    };
    this.socket.onclose=()=>{this.closed=true;this.wake?.();clearTimeout(this.timer);this.onState('disconnected');};
    this.socket.onerror=()=>this.onState('disconnected');
    this.socket.onopen=()=>{void this.run().catch(e=>{this.onState(String(e));this.dispose();});};
  }
  private async read(n:number):Promise<Uint8Array> {
    if(!Number.isInteger(n)||n<0||n>32*1024*1024) throw new Error('RFB payload too large');
    while(this.available<n) {if(this.closed) throw new Error('RFB closed');await new Promise<void>(resolve=>this.wake=resolve);}
    const out=new Uint8Array(n);let at=0;
    while(at<n) {
      const chunk=this.chunks[0], take=Math.min(n-at,chunk.length-this.offset);
      out.set(chunk.subarray(this.offset,this.offset+take),at);at+=take;this.offset+=take;
      if(this.offset===chunk.length) {this.chunks.shift();this.offset=0;}
    }
    this.available-=n;return out;
  }
  private send(bytes:number[]|Uint8Array) {if(!this.closed&&this.socket.readyState===WebSocket.OPEN) this.socket.send(new Uint8Array(bytes));}
  private resize(w:number,h:number) {
    if(w<1||h<1||w*h>4*1024*1024) throw new Error('Invalid framebuffer dimensions');
    this.width=this.framebuffer.width=w;this.height=this.framebuffer.height=h;
  }
  private request(full=false) {this.send([3,full?0:1,0,0,0,0,this.width>>8,this.width&255,this.height>>8,this.height&255]);}
  private async run() {
    const version=new TextDecoder().decode(await this.read(12));
    if(!version.startsWith('RFB 003.00')||+version.slice(8,11)<7) throw new Error('RFB 3.7+ required');
    this.send(new TextEncoder().encode('RFB 003.008\n'));
    const count=(await this.read(1))[0];
    if(!count||!(await this.read(count)).includes(1)) throw new Error('QEMU VNC no-auth required');
    this.send([1]);if(new DataView((await this.read(4)).buffer).getUint32(0)!==0) throw new Error('RFB security failure');
    this.send([1]); // Shared: preserve Mirage's native display client.
    const init=new DataView((await this.read(24)).buffer);
    this.resize(init.getUint16(0),init.getUint16(2));await this.read(init.getUint32(20));
    // Request RGBA byte order, 32bpp/24 depth, little endian, true colour.
    this.send([0,0,0,0,32,24,0,1,0,255,0,255,0,255,0,8,16,0,0,0]);
    this.send([2,0,0,3,0,0,0,0,0,0,0,1,255,255,255,33]);
    this.onState('connected');this.request(true);
    while(!this.closed) {
      const type=(await this.read(1))[0];
      if(type===0) {
        const header=new DataView((await this.read(3)).buffer), count=header.getUint16(1);
        let resized=false;
        for(let i=0;i<count;i++) {
          const r=new DataView((await this.read(12)).buffer);
          const x=r.getUint16(0),y=r.getUint16(2),w=r.getUint16(4),h=r.getUint16(6),encoding=r.getInt32(8);
          if(encoding===-223) {this.resize(w,h);resized=true;continue;}
          if(x+w>this.width||y+h>this.height) throw new Error('Rectangle outside framebuffer');
          const ctx=this.framebuffer.getContext('2d')!;
          if(encoding===0) {
            const pixels=await this.read(w*h*4);for(let a=3;a<pixels.length;a+=4) pixels[a]=255;
            if(w&&h) ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels),w,h),x,y);
          } else if(encoding===1) {
            const source=new DataView((await this.read(4)).buffer),sx=source.getUint16(0),sy=source.getUint16(2);
            if(sx+w>this.width||sy+h>this.height) throw new Error('Invalid CopyRect');
            ctx.drawImage(this.framebuffer,sx,sy,w,h,x,y,w,h);
          } else throw new Error('Unsupported RFB encoding '+encoding);
        }
        // A FramebufferUpdate is a transaction: network reads may yield between
        // rectangles, so only the offscreen surface can receive partial data.
        // Copy the completed framebuffer with one visible drawing operation.
        const sizeChanged=this.canvas.width!==this.width||this.canvas.height!==this.height;
        if(sizeChanged){this.canvas.width=this.width;this.canvas.height=this.height;}
        this.canvas.getContext('2d')!.drawImage(this.framebuffer,0,0);
        if(sizeChanged)this.onResize();
        this.onFrame?.();
        // Delay new requests rather than dropping incremental rectangles.
        await new Promise<void>(resolve=>{this.timer=setTimeout(resolve,1000/this.fps);});
        if(!this.closed) this.request(resized);
      } else if(type===2) { /* Bell */ }
      else if(type===3) {const h=new DataView((await this.read(7)).buffer);await this.read(h.getUint32(3));}
      else if(type===1) {const h=new DataView((await this.read(5)).buffer);await this.read(h.getUint16(3)*6);}
      else throw new Error('Unsupported RFB message '+type);
    }
  }
  pointer(x:number,y:number,down:boolean) {
    x=Math.max(0,Math.min(this.width-1,Math.round(x)));y=Math.max(0,Math.min(this.height-1,Math.round(y)));
    this.send([5,down?1:0,x>>8,x&255,y>>8,y&255]);
  }
  dispose() {this.closed=true;clearTimeout(this.timer);this.wake?.();this.socket.close();this.chunks=[];this.available=0;}
}
