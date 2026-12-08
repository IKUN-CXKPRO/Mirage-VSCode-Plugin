import {test} from 'node:test';
import * as assert from 'node:assert/strict';
import {createServer,IncomingMessage,ServerResponse} from 'node:http';
import {createHash,createPublicKey,verify} from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {AstroBoxClient,AstroBoxApiError,astroBoxOrigin,configuredAstroBoxOrigin} from '../src/services/AstroBoxClient';
const json=(res:ServerResponse,status:number,data:unknown)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
const error=(res:ServerResponse,status:number,code:string)=>json(res,status,{error:{code,message:code}});
async function fixture(options:{denied?:boolean;rejectUpload?:boolean;dropInstall?:boolean}={}) {
  const secrets=new Map<string,string>();let identity:any,paired=false,sessionCount=0,pairingCount=0,installCount=0;
  let expireNext=false;let uploadBody=Buffer.alloc(0);let uploadContentType='';let installed:any;let deleted='';const signingPayload=Buffer.from('server-nonce/independent-protocol-test');
  const server=createServer(async(req:IncomingMessage,res:ServerResponse)=>{
    const chunks:Buffer[]=[];for await(const c of req)chunks.push(c);const raw=Buffer.concat(chunks);const body=req.headers['content-type']?.includes('application/json')?JSON.parse(raw.toString()):undefined;
    if(req.url==='/v2/auth/challenges') {
      if(!paired)return error(res,403,'client_not_paired');
      assert.equal(body.fingerprint,createHash('sha256').update(Buffer.from(identity.publicKey,'base64url')).digest('hex'));
      return json(res,200,{challengeId:'nonce-id',signingPayload:signingPayload.toString('base64url')});
    }
    if(req.url==='/v2/auth/pairing-requests') {identity=body;pairingCount++;assert.deepEqual(body.requestedScopes,['device.read','resource.install','resource.control','queue.read']);return json(res,201,{pairingId:'pair/id',expiresAt:new Date(Date.now()+60000).toISOString()});}
    if(req.url==='/v2/auth/pairing-requests/pair%2Fid') {paired=!options.denied;return json(res,200,{state:options.denied?'denied':'granted'});}
    if(req.url==='/v2/auth/sessions') {
      assert.equal(body.challengeId,'nonce-id');assert.ok(verify(null,signingPayload,createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:identity.publicKey},format:'jwk'}),Buffer.from(body.signature,'base64url')));
      sessionCount++;return json(res,200,{token:'session-'+sessionCount,expiresAt:new Date(Date.now()+60000).toISOString()});
    }
    if(expireNext){expireNext=false;return error(res,401,'session_expired');}
    if(req.headers.authorization!=='Bearer session-'+sessionCount)return error(res,401,'missing_session');
    if(req.url==='/v2/devices')return json(res,200,{devices:[{deviceId:'device/A',name:'设备 A',connectionState:'connected',authkey:'must-never-leave-client'},{deviceId:'device-B',name:'设备 B',connectionState:'disconnected'}]});
    if(req.url==='/v2/uploads') {
      if(options.rejectUpload)return error(res,413,'file_too_large');
      uploadBody=raw;uploadContentType=String(req.headers['content-type']);return json(res,201,{uploadId:'upload/id'});
    }
    if(req.url==='/v2/uploads/upload%2Fid'&&req.method==='DELETE'){deleted='upload/id';res.writeHead(204);return res.end();}
    if(req.url==='/v2/queue/install') {
      installCount++;installed=body;if(options.dropInstall){req.socket.destroy();return;}
      return json(res,201,{taskId:'task/id',deviceId:body.deviceId,status:'queued'});
    }
    if(req.url==='/v2/queue/tasks/task%2Fid')return json(res,200,{taskId:'task/id',deviceId:'device/A',status:'succeeded',progress:1});
    if(req.url==='/v2/queue/status')return json(res,200,{devices:[{deviceId:'device/A',status:'idle',items:[]}]});
    return error(res,404,'not_found');
  });
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(server.address() as any).port}`;let notices=0;
  const store={async get(k:string){return secrets.get(k);},async store(k:string,v:string){secrets.set(k,v);}};
  const client=new AstroBoxClient(origin,store,()=>notices++);
  return {client,secrets,store,origin,expire(){expireNext=true;},stats:()=>({pairingCount,sessionCount,installCount,notices,uploadBody,uploadContentType,installed,deleted}),async close(){server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}};
}
test('AstroBox only accepts loopback origins, without credentials or hidden paths',()=>{
  assert.equal(astroBoxOrigin('http://127.0.0.1:18999'),'http://127.0.0.1:18999');assert.equal(astroBoxOrigin('http://[::1]:1234/'),'http://[::1]:1234');
  for(const url of ['http://192.168.1.2:10721','https://example.com','http://localhost/other','http://u:p@localhost','file:///tmp/a','http://localhost/?token=abc','http://localhost/#fragment'])assert.throws(()=>astroBoxOrigin(url));
});
test('AstroBox pairs using Ed25519, strips device secrets, and shares concurrent authentication',async()=>{
  const f=await fixture();try{
    const [devices]=await Promise.all([f.client.devices(),f.client.queue()]);
    assert.equal(devices.length,2);assert.deepEqual(devices[0],{deviceId:'device/A',name:'设备 A',connectionState:'connected'});
    assert.equal(f.stats().pairingCount,1);assert.equal(f.stats().sessionCount,1);assert.equal(f.stats().notices,1);
    assert.equal(f.secrets.size,1);const persisted=JSON.parse([...f.secrets.values()][0]);assert.ok(persisted.privateKey);assert.equal(persisted.token,undefined);
    const restarted=new AstroBoxClient(f.origin,f.store);await restarted.devices();assert.equal(f.stats().pairingCount,1);assert.equal(f.stats().sessionCount,2);
  }finally{await f.close();}
});
test('AstroBox refreshes an expired session once without requesting pairing again',async()=>{
  const f=await fixture();try{await f.client.devices();f.expire();await f.client.devices();assert.equal(f.stats().sessionCount,2);assert.equal(f.stats().pairingCount,1);}finally{await f.close();}
});
test('AstroBox uploads bytes as multipart and pins enqueue to the selected device ID',async()=>{
  const f=await fixture(),directory=await fs.mkdtemp(path.join(os.tmpdir(),'mirage-astrobox-')),file=path.join(directory,'应用.rpk');
  try{
    const content=Buffer.from([0,255,13,10,1,2,3]);await fs.writeFile(file,content);
    const upload=await f.client.upload(file);assert.equal(upload,'upload/id');assert.match(f.stats().uploadContentType,/multipart\/form-data; boundary=/);assert.ok(f.stats().uploadBody.includes(content));
    const task=await f.client.install('device/A',upload);assert.deepEqual(f.stats().installed,{deviceId:'device/A',uploadId:'upload/id'});assert.equal(task.taskId,'task/id');assert.equal((await f.client.task(task.taskId)).status,'succeeded');
    await f.client.removeUpload(upload);assert.equal(f.stats().deleted,upload);await assert.rejects(()=>f.client.upload(directory));
  }finally{await f.close();await fs.rm(directory,{recursive:true,force:true});}
});
test('AstroBox surfaces denial and never retries ambiguous enqueue mutations',async()=>{
  const denied=await fixture({denied:true});try{await assert.rejects(()=>denied.client.devices(),/denied/);assert.equal(denied.stats().sessionCount,0);}finally{await denied.close();}
  const dropped=await fixture({dropInstall:true});try{await dropped.client.devices();await assert.rejects(()=>dropped.client.install('device/A','upload/id'));assert.equal(dropped.stats().installCount,1);}finally{await dropped.close();}
});
test('AstroBox cancellation before a request does not authenticate or enqueue',async()=>{
  const f=await fixture();try{const controller=new AbortController();controller.abort();await assert.rejects(()=>f.client.install('device/A','unused',controller.signal));assert.equal(f.stats().installCount,0);}finally{await f.close();}
});

test('AstroBox uses port 10721 for missing or blank configuration and preserves custom ports',()=>{
  for(const value of [undefined,null,'','   '])assert.equal(configuredAstroBoxOrigin(value),'http://127.0.0.1:10721');
  assert.equal(configuredAstroBoxOrigin('http://127.0.0.1:19021'),'http://127.0.0.1:19021');
  assert.throws(()=>configuredAstroBoxOrigin('http://example.com:19021'));
});
