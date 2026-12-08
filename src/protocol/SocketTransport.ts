import * as net from 'node:net';
import * as path from 'node:path';
export function socketOptions(endpoint:string):net.NetConnectOpts {
  if(endpoint.startsWith('unix:')&&path.isAbsolute(endpoint.slice(5))) return {path:endpoint.slice(5)};
  if(/^tcp:\d+$/.test(endpoint)) {
    const port=Number(endpoint.slice(4)); if(port>0&&port<=65535) return {host:'127.0.0.1',port};
  }
  throw new Error('Invalid local Mirage endpoint');
}
export function connect(endpoint:string,timeout=3000):Promise<net.Socket> {
  return new Promise((resolve,reject)=>{
    const socket=net.createConnection(socketOptions(endpoint));
    const timer=setTimeout(()=>socket.destroy(new Error('Mirage socket connection timed out')),timeout);
    const fail=(e:Error)=>{clearTimeout(timer);reject(e);};
    socket.once('error',fail);
    socket.once('connect',()=>{clearTimeout(timer);socket.removeListener('error',fail);socket.setNoDelay(true);resolve(socket);});
  });
}
