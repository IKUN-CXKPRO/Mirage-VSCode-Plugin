import {createHash,createPrivateKey,generateKeyPairSync,sign} from 'node:crypto';
import {openAsBlob} from 'node:fs';
import {stat} from 'node:fs/promises';
import {basename,isAbsolute} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

export interface AstroBoxSecrets {get(key:string):Thenable<string|undefined>|Promise<string|undefined>;store(key:string,value:string):Thenable<void>|Promise<void>}
export interface AstroBoxDevice {deviceId:string;name:string;connectionState:string}
export interface AstroBoxTask {taskId:string;deviceId:string;status:string;progress:number;progressDesc?:string;errorCode?:string;errorDetail?:string;resultUnknown?:boolean}
export class AstroBoxApiError extends Error {
  constructor(public status:number,public code:string,message:string){super(message);}
}
export const DEFAULT_ASTROBOX_API_URL='http://127.0.0.1:10721';
export function configuredAstroBoxOrigin(value:unknown):string {
  return astroBoxOrigin(typeof value==='string'&&value.trim()?value.trim():DEFAULT_ASTROBOX_API_URL);
}
export function astroBoxOrigin(value:string):string {
  const url=new URL(value);
  if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','[::1]','localhost'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('AstroBox API must use a loopback HTTP(S) origin. / AstroBox API 地址必须是本机回环 HTTP(S) 地址。');
  return url.origin;
}
interface Identity {publicKey:string;privateKey:string}
const scopes=['device.read','resource.install','resource.control','queue.read'];
export class AstroBoxClient {
  readonly origin:string;
  private identity?:Identity;private session?:{token:string;expiresAt:number};private authentication?:Promise<string>;
  private readonly secretKey:string;
  constructor(origin:string,private secrets:AstroBoxSecrets,private pairing:()=>void=()=>{}) {
    this.origin=astroBoxOrigin(origin);this.secretKey=`mirage.astrobox.identity:${this.origin}`;
  }
  private async identityForClient():Promise<Identity> {
    if(this.identity)return this.identity;
    const stored=await this.secrets.get(this.secretKey);
    if(stored){const value=JSON.parse(stored);if(typeof value.publicKey!=='string'||typeof value.privateKey!=='string')throw new Error('Invalid AstroBox client identity in SecretStorage');return this.identity=value;}
    const pair=generateKeyPairSync('ed25519'),jwk=pair.publicKey.export({format:'jwk'});
    if(!jwk.x)throw new Error('Cannot create AstroBox client identity');
    const identity={publicKey:jwk.x,privateKey:pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')};
    await this.secrets.store(this.secretKey,JSON.stringify(identity));return this.identity=identity;
  }
  private async request<T>(route:string,init:RequestInit={},signal?:AbortSignal,timeout=10000):Promise<T> {
    signal?.throwIfAborted();
    const combined=signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout);
    let response:Response;
    try {response=await fetch(this.origin+route,{...init,redirect:'error',signal:combined});}
    catch(e){if(signal?.aborted)throw signal.reason;throw new Error('Cannot reach AstroBox local API. Open AstroBox and enable local API control. / 无法连接 AstroBox 本地 API，请启动 AstroBox 并允许本地 API 控制。');}
    const reader=response.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
    if(reader)try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024){await reader.cancel();throw new Error('AstroBox response exceeds limit');}chunks.push(value);}}finally{reader.releaseLock();}
    const text=Buffer.concat(chunks).toString('utf8');let data:any;
    try {data=text?JSON.parse(text):undefined;}catch {throw new Error(`AstroBox returned invalid JSON (${response.status})`);}
    if(!response.ok)throw new AstroBoxApiError(response.status,data?.error?.code??`http_${response.status}`,data?.error?.message??`AstroBox HTTP ${response.status}`);
    return data as T;
  }
  private json<T>(route:string,body:unknown,signal?:AbortSignal) {return this.request<T>(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},signal);}
  private async authenticate(signal?:AbortSignal):Promise<string> {
    if(this.session&&this.session.expiresAt>Date.now()+5000)return this.session.token;
    if(this.authentication)return this.authentication;
    const operation=this.createSession(signal);this.authentication=operation;
    try{return await operation;}finally{if(this.authentication===operation)this.authentication=undefined;}
  }
  private async createSession(signal?:AbortSignal):Promise<string> {
    const identity=await this.identityForClient(),fingerprint=createHash('sha256').update(Buffer.from(identity.publicKey,'base64url')).digest('hex');
    const challenge=()=>this.json<{challengeId:string;signingPayload:string}>('/v2/auth/challenges',{fingerprint},signal);
    let nonce:Awaited<ReturnType<typeof challenge>>;
    try{nonce=await challenge();}
    catch(e){
      if(!(e instanceof AstroBoxApiError)||e.code!=='client_not_paired'){
        if(e instanceof AstroBoxApiError&&e.status===404)throw new Error('AstroBox Local API v2 is required. / 请更新 AstroBox 至支持 Local API v2 的版本。');throw e;
      }
      const pair=await this.json<{pairingId:string;expiresAt:string}>('/v2/auth/pairing-requests',{clientName:'Mirage for VS Code',publicKey:identity.publicKey,requestedScopes:scopes,deviceAllowlist:[]},signal);
      if(typeof pair.pairingId!=='string')throw new Error('Invalid AstroBox pairing response');
      this.pairing();const expires=Date.parse(pair.expiresAt),deadline=Math.min(Date.now()+300000,Number.isFinite(expires)?expires:Infinity);
      let granted=false;
      while(Date.now()<deadline){
        const state=await this.request<{state:string}>(`/v2/auth/pairing-requests/${encodeURIComponent(pair.pairingId)}`,{},signal);
        if(state.state==='granted'){granted=true;break;}
        if(['denied','expired','canceled','cancelled'].includes(state.state))throw new Error('AstroBox pairing was denied or expired. / AstroBox 配对被拒绝或已过期。');
        await sleep(1000,undefined,{signal});
      }
      if(!granted)throw new Error('AstroBox pairing approval timed out. / 等待 AstroBox 配对授权超时。');
      nonce=await challenge();
    }
    if(typeof nonce.signingPayload!=='string'||typeof nonce.challengeId!=='string')throw new Error('Invalid AstroBox challenge');
    const signature=sign(null,Buffer.from(nonce.signingPayload,'base64url'),createPrivateKey({key:Buffer.from(identity.privateKey,'base64'),format:'der',type:'pkcs8'})).toString('base64url');
    const session=await this.json<{token:string;expiresAt:string}>('/v2/auth/sessions',{challengeId:nonce.challengeId,signature},signal);
    const expiresAt=Date.parse(session.expiresAt);
    if(typeof session.token!=='string'||!Number.isFinite(expiresAt)||expiresAt<=Date.now())throw new Error('Invalid AstroBox session');
    this.session={token:session.token,expiresAt};return session.token;
  }
  private async authorized<T>(route:string,init:RequestInit={},signal?:AbortSignal,timeout?:number):Promise<T> {
    for(let attempt=0;attempt<2;attempt++){
      const token=await this.authenticate(signal),headers=new Headers(init.headers);headers.set('Authorization',`Bearer ${token}`);
      try{return await this.request<T>(route,{...init,headers},signal,timeout);}
      catch(e){if(!(e instanceof AstroBoxApiError)||e.status!==401||attempt!==0)throw e;this.session=undefined;}
    }
    throw new Error('AstroBox session rejected');
  }
  async devices(signal?:AbortSignal):Promise<AstroBoxDevice[]> {
    const result=await this.authorized<{devices:AstroBoxDevice[]}>('/v2/devices',{},signal);
    if(!Array.isArray(result?.devices))throw new Error('Invalid AstroBox device list');
    // Whitelist public identity only: device responses can contain auth keys.
    return result.devices.filter(d=>typeof d.deviceId==='string'&&typeof d.name==='string'&&typeof d.connectionState==='string').map(d=>({deviceId:d.deviceId,name:d.name,connectionState:d.connectionState}));
  }
  async upload(file:string,signal?:AbortSignal):Promise<string> {
    if(!isAbsolute(file)||!(await stat(file)).isFile())throw new Error('Select a regular local file. / 请选择本机上的普通文件。');
    // File-backed Blob streams bytes without loading the whole archive into the extension host.
    const form=new FormData();form.append('file',await openAsBlob(file,{type:'application/octet-stream'}),basename(file));
    const result=await this.authorized<{uploadId:string}>('/v2/uploads',{method:'POST',body:form},signal,120000);
    if(typeof result?.uploadId!=='string'||!result.uploadId)throw new Error('AstroBox returned no upload ID');return result.uploadId;
  }
  async removeUpload(uploadId:string){await this.authorized(`/v2/uploads/${encodeURIComponent(uploadId)}`,{method:'DELETE'});}
  async install(deviceId:string,uploadId:string,signal?:AbortSignal):Promise<AstroBoxTask> {
    const task=await this.authorized<AstroBoxTask>('/v2/queue/install',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({deviceId,uploadId})},signal,30000);
    if(typeof task?.taskId!=='string'||!task.taskId||task.deviceId!==deviceId)throw new Error('AstroBox returned an invalid install task; check its queue before retrying. / 安装任务响应异常，请检查 AstroBox 队列后再重试。');return task;
  }
  async task(taskId:string,signal?:AbortSignal):Promise<AstroBoxTask> {
    const task=await this.authorized<AstroBoxTask>(`/v2/queue/tasks/${encodeURIComponent(taskId)}`,{},signal);
    if(task?.taskId!==taskId||typeof task.status!=='string')throw new Error('Invalid AstroBox task response');return task;
  }
  async queue(signal?:AbortSignal):Promise<{devices:{deviceId:string;status:string;items:AstroBoxTask[]}[]}>{return this.authorized('/v2/queue/status',{},signal);}
}
