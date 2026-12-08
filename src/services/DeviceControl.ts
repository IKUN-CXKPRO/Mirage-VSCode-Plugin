import {DeviceManager} from '../core/DeviceManager';
import {Settings} from '../core/models';
import {runCLI} from './MirageCLI';
import {processState} from '../core/MirageLibrary';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
export class DeviceControl {
  private busy=new Set<string>();
  constructor(private manager:DeviceManager,private settings:()=>Settings){}
  async run(action:'start'|'stop'|'restart',id:string) {
    if(this.busy.has(id))throw new Error('A device operation is already in progress');
    const session=this.manager.sessions.get(id),d=session?.device,library=this.manager.library;
    if(!d||!session||!library)throw new Error('Device not found');
    this.busy.add(id);
    try {
      if(action==='start'&&d.runtime&&await processState(d.runtime)==='running')return;
      if(action!=='start'&&d.runtime) {
        await session.releaseInputs();
        await session.execute(q=>q.execute('quit')).catch(async e=>{
          // quit may close before its reply. Only accept this if the process exits.
          await delay(150);if(await processState(d.runtime!)==='running')throw e;
        });
        const until=Date.now()+15000;
        while(await processState(d.runtime)==='running') {if(Date.now()>until)throw new Error('QEMU has not exited; start was cancelled');await delay(150);}
        await session.releaseInputs();
      }
      if(action!=='stop') await runCLI(this.settings(),library.root,['boot',d.id]);
    } finally {this.busy.delete(id);await this.manager.refresh();}
  }
}
