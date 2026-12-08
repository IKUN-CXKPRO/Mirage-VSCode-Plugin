import {test} from 'node:test';
import * as assert from 'node:assert/strict';
import * as net from 'node:net';
import WebSocket from 'ws';
import {QmpClient} from '../src/protocol/QmpClient';
import {VncBridge} from '../src/protocol/VncBridge';
const listen=(s:net.Server)=>new Promise<number>(resolve=>s.listen(0,'127.0.0.1',()=>resolve((s.address() as net.AddressInfo).port)));
test('QMP correlates responses and ignores asynchronous events',async()=>{
  const server=net.createServer(s=>{
    s.write('{"QMP":{"version":{}}}\r\n');let buf='';s.on('data',data=>{buf+=data;let i;while((i=buf.indexOf('\n'))>=0){const m=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);s.write(JSON.stringify({event:'STOP'})+'\n');s.write(JSON.stringify({return:m.execute==='query-status'?{running:true}:{},id:m.id})+'\n');}});
  });
  const port=await listen(server);const q=await QmpClient.open(`tcp:${port}`);
  try {assert.equal((await q.execute('query-status')).running,true);} finally{q.dispose();await new Promise<void>(r=>server.close(()=>r()));}
});
test('bridge authenticates token and origin, forwards binary, preserves backend on disposal',async()=>{
  let connections=0;const server=net.createServer(s=>{connections++;s.on('error',()=>{});s.on('data',data=>s.write(data));});const port=await listen(server);
  const bridge=new VncBridge(`tcp:${port}`,'http://mirage.test');const url=await bridge.start();
  const rejected=(target:string,origin:string)=>new Promise<void>((resolve,reject)=>{const ws=new WebSocket(target,{origin});ws.on('open',()=>{ws.terminate();reject(new Error('Unauthorized accepted'));});ws.on('error',()=>resolve());});
  try {
    await rejected(url,'http://wrong.test');await rejected(url.slice(0,-1)+'x','http://mirage.test');assert.equal(connections,0);
    const ws=new WebSocket(url,{origin:'http://mirage.test'});await new Promise<void>(r=>ws.on('open',r));
    // Bridge connects backend asynchronously; wait until that socket is ready.
    while(!connections)await new Promise(r=>setTimeout(r,5));
    const echoed=new Promise<Buffer>(r=>ws.once('message',d=>r(d as Buffer)));ws.send(Buffer.from([1,2,3]));assert.deepEqual(await echoed,Buffer.from([1,2,3]));
    ws.close();await new Promise<void>(r=>ws.once('close',()=>r()));assert.equal(server.listening,true);
  } finally{bridge.dispose();await new Promise<void>(r=>server.close(()=>r()));}
});
