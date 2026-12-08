import {Device} from './models';
import {endpoints,processState} from './MirageLibrary';
import {QmpClient} from '../protocol/QmpClient';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
export class DeviceSession {
  private qmp?:QmpClient;private queue:Promise<unknown>=Promise.resolve();private idle?:NodeJS.Timeout;
  private keys=new Set<string>();private finger=false;private point={x:0,y:0};private closed=false;
  private queued=0;
  constructor(public device:Device) {}
  get signature() {return JSON.stringify(this.device.runtime);}
  private async monitor() {
    if(this.closed) throw new Error('Device session closed');
    if(!this.device.runtime||(!this.qmp&&await processState(this.device.runtime)!=='running'))throw new Error('Device is not running');
    const endpoint=endpoints(this.device.runtime,this.device.id).qmpAux;
    if(!endpoint)throw new Error('Mirage runtime has no auxiliary QMP; update Mirage.');
    return this.qmp??=await QmpClient.open(endpoint);
  }
  execute<T>(action:(q:QmpClient)=>Promise<T>):Promise<T> {
    if(this.closed)return Promise.reject(new Error('Device session closed'));
    if(this.queued>=64)return Promise.reject(new Error('Device input queue is full'));
    this.queued++;
    const operation=this.queue.catch(()=>{}).then(async()=>{
      clearTimeout(this.idle);
      try {return await action(await this.monitor());}
      catch(e){this.qmp?.dispose();this.qmp=undefined;throw e;}
      finally {
        this.queued--;
        // Short leases give miragectl and other tools access between interactions.
        this.idle=setTimeout(()=>{if(!this.keys.size&&!this.finger){this.qmp?.dispose();this.qmp=undefined;}},300);
      }
    });
    this.queue=operation;return operation;
  }
  async key(qcode:string,down:boolean) {
    if(!this.device.profile?.buttons.some(b=>b.qcode===qcode))throw new Error('Unknown hardware key for this profile');
    return this.execute(async q=>{
      await q.execute('input-send-event',{events:[{type:'key',data:{down,key:{type:'qcode',data:qcode}}}]});
      if(down)this.keys.add(qcode);else this.keys.delete(qcode);
    });
  }
  touch(x:number,y:number,down:boolean,width:number,height:number) {
    return this.execute(async q=>{
      const abs=[{type:'abs',data:{axis:'x',value:Math.round(x/Math.max(1,width-1)*32767)}},{type:'abs',data:{axis:'y',value:Math.round(y/Math.max(1,height-1)*32767)}}];
      const transition=this.finger!==down;
      if(transition&&!down) {await q.execute('input-send-event',{events:abs});await delay(20);}
      await q.execute('input-send-event',{events:[...abs,{type:'btn',data:{down,button:'left'}}]});
      this.finger=down;this.point={x,y};if(transition)await delay(60);
    });
  }
  async releaseInputs() {
    await this.queue.catch(()=>{});
    if(this.qmp) {
      const q=this.qmp;
      try {
        const events:any[]=[...this.keys].map(key=>({type:'key',data:{down:false,key:{type:'qcode',data:key}}}));
        if(this.finger) events.push({type:'btn',data:{down:false,button:'left'}});
        if(events.length)await q.execute('input-send-event',{events});
      } catch {} finally {this.keys.clear();this.finger=false;q.dispose();this.qmp=undefined;}
    }
  }
  async dispose() {this.closed=true;clearTimeout(this.idle);await this.releaseInputs();clearTimeout(this.idle);}
}
