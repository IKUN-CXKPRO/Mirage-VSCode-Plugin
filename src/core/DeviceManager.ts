import {EventEmitter} from 'node:events';
import {MirageLibrary} from './MirageLibrary';
import {Device,Settings} from './models';
import {DeviceSession} from './DeviceSession';
export class DeviceManager extends EventEmitter {
  devices:Device[]=[];selected?:string;library?:MirageLibrary;
  sessions=new Map<string,DeviceSession>();private timer?:NodeJS.Timeout;private busy=false;private closed=false;
  constructor(private settings:()=>Settings,private report:(e:unknown)=>void,selected?:string){super();this.selected=selected;}
  async start() {await this.refresh(true);if(!this.closed)this.timer=setInterval(()=>void this.refresh(),1000);}
  async refresh(reopen=false) {
    if(this.busy||this.closed)return;this.busy=true;
    try {
      if(!this.library||reopen) {
        const next=await MirageLibrary.open(this.settings());
        if(this.library?.root!==next.root) {for(const s of this.sessions.values())await s.dispose();this.sessions.clear();}
        this.library=next;
      }
      const devices=await this.library.devices();if(this.closed)return;
      for(const [id,s] of this.sessions) {
        const d=devices.find(d=>d.id===id);
        if(!d||JSON.stringify(d.runtime)!==s.signature) {await s.dispose();this.sessions.delete(id);}else s.device=d;
      }
      this.devices=devices;
      if(!devices.some(d=>d.id===this.selected))this.selected=devices.find(d=>d.state==='running')?.id??devices[0]?.id;
      for(const d of devices)if(!this.sessions.has(d.id))this.sessions.set(d.id,new DeviceSession(d));
      this.emit('change');
    } catch(e){this.report(e);}finally{this.busy=false;}
  }
  select(id:string) {if(this.devices.some(d=>d.id===id)){this.selected=id;this.emit('change');}}
  get current(){return this.devices.find(d=>d.id===this.selected);}
  async dispose(){this.closed=true;clearInterval(this.timer);await Promise.allSettled([...this.sessions.values()].map(s=>s.dispose()));this.sessions.clear();this.removeAllListeners();}
}
