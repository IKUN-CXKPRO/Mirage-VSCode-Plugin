import {createServer,Server} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';
import {Socket} from 'node:net';
import {connect} from './SocketTransport';
// One grant owns one endpoint. No target address can be supplied by the browser.
export class VncBridge {
  private server?:Server; private wss?:WebSocketServer; private sockets=new Set<Socket>();
  private token=randomBytes(32).toString('hex'); private disposed=false;
  private browser?:WebSocket;
  constructor(private endpoint:string,private origin:string) {}
  async start():Promise<string> {
    const server=this.server=createServer((_req,res)=>{res.writeHead(404);res.end();});
    const wss=this.wss=new WebSocketServer({noServer:true,maxPayload:65536,perMessageDeflate:false});
    server.on('upgrade',(req,socket,head)=>{
      const supplied=req.url?.slice(1)??'';
      const suppliedBytes=Buffer.from(supplied),expected=Buffer.from(this.token);
      const ok=suppliedBytes.length===expected.length&&timingSafeEqual(suppliedBytes,expected);
      if(!ok||req.headers.origin!==this.origin||this.browser||this.disposed) {socket.destroy();return;}
      wss.handleUpgrade(req,socket,head,ws=>{this.browser=ws;void this.attach(ws);});
    });
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
    const addr=server.address();if(!addr||typeof addr==='string') throw new Error('No loopback port');
    return `ws://127.0.0.1:${addr.port}/${this.token}`;
  }
  private async attach(ws:WebSocket) {
    let backend:Socket|undefined;
    // Attach close listener before asynchronous backend connect.
    ws.on('close',()=>{backend?.destroy();if(this.browser===ws) this.browser=undefined;});
    ws.on('error',()=>backend?.destroy());
    try {
      backend=await connect(this.endpoint);
      if(this.disposed||ws.readyState!==WebSocket.OPEN) {backend.destroy();return;}
      const socket=backend;this.sockets.add(socket);
      socket.on('close',()=>{this.sockets.delete(socket);ws.close();});
      socket.on('error',()=>ws.close(1011,'VNC unavailable'));
      socket.on('data',data=>{
        socket.pause();
        if(ws.readyState!==WebSocket.OPEN) return socket.destroy();
        ws.send(data,{binary:true},err=>{if(err) socket.destroy(); else socket.resume();});
      });
      ws.on('message',(data,binary)=>{
        if(!binary||socket.writableLength>256*1024) {ws.close(1008,'Invalid VNC data');return;}
        if(!socket.write(data as Buffer)) {ws.pause();socket.once('drain',()=>ws.resume());}
      });
      socket.resume();
    } catch {ws.close(1011,'VNC unavailable');}
  }
  dispose() {
    if(this.disposed) return;this.disposed=true;
    this.browser?.terminate();for(const socket of this.sockets) socket.destroy();this.sockets.clear();
    this.wss?.close();this.server?.close();
  }
}
