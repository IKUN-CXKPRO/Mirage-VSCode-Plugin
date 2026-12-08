// Opt-in destructive testing is restricted to a newly created disposable library/VM.
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as assert from 'node:assert/strict';
import {MirageLibrary,readJSON,processState,endpoints} from '../src/core/MirageLibrary';
import {DeviceManager} from '../src/core/DeviceManager';
import {DeviceControl} from '../src/services/DeviceControl';
import {exec,runCLI} from '../src/services/MirageCLI';
import {QmpClient} from '../src/protocol/QmpClient';
import {connect} from '../src/protocol/SocketTransport';
import {Settings} from '../src/core/models';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const defaults:Settings={libraryPath:'',cliPath:'',sourcePath:'',executablePath:'',autoConnect:true,autoReconnect:true,showDeviceFrame:true,historyLines:100,maxFps:30,pauseWhenHidden:true};
 const baseline=await MirageLibrary.open(defaults),original=await baseline.devices(),running=original.find(d=>d.runtime)!;assert.ok(running);
 const target=process.env.MIRAGE_TEST_KEYS?original.find(d=>d.profile?.buttons.length):running;assert.ok(target);
 const record=await readJSON(path.join(target.directory,'device.json'));
 await fs.mkdir('.local',{recursive:true});const root=await fs.mkdtemp(path.resolve('.local/lifecycle-'));
 await fs.symlink(path.join(baseline.root,'Firmwares'),path.join(root,'Firmwares'),'dir');
 const settings={...defaults,libraryPath:root,executablePath:running.runtime!.qemu};
 const errors:string[]=[];const manager=new DeviceManager(()=>settings,e=>errors.push(String(e))),control=new DeviceControl(manager,()=>settings);
 let id:string|undefined;
 try{
   // Never print create stdout: Mirage emits factory auth keys there.
   await runCLI(settings,root,['create','VS Code disposable verification','--firmware',record.firmwareID,'--profile',record.profileID]);
   await manager.start();id=manager.devices[0].id;await control.run('start',id);await manager.refresh();
   let device=manager.devices[0];assert.equal(device.state,'running');const first=device.runtime!.pid;
   const actual=await exec(process.execPath,[path.resolve('.test-build/verify-real.js')],{env:{...process.env,MIRAGE_LIBRARY:root,MIRAGE_TEST_DWELL_MS:'25000'},timeout:70000});
   console.log('Disposable VM VNC verification:',actual.stdout);
   await fs.cp(path.join(device.directory,'Logs'),path.resolve('.local/lifecycle-logs'),{recursive:true});
   const vnc=await connect(endpoints(device.runtime!,id).vnc);await new Promise<void>((resolve,reject)=>{vnc.once('data',b=>{assert.ok(b.toString().startsWith('RFB'));resolve();});vnc.once('error',reject);});vnc.destroy();
   await control.run('start',id);assert.equal(manager.devices[0].runtime?.pid,first,'Start must not duplicate VM');
   // No hardcoded hardware keys: test only profile-defined keys, when present.
   const key=device.profile?.buttons[0];if(key){await manager.sessions.get(id)!.key(key.qcode,true);await delay(120);await manager.sessions.get(id)!.key(key.qcode,false);}
   await control.run('restart',id);await manager.refresh();device=manager.devices[0];assert.equal(device.state,'running');assert.notEqual(device.runtime!.pid,first);const second=device.runtime!.pid;
   assert.ok((await fs.readdir(path.join(device.directory,'Logs','Previous Boot'))).length>0);
   const q=await QmpClient.open(endpoints(device.runtime!,id).qmpAux!);const status=await q.execute('query-status');q.dispose();assert.equal(status.running,true);
   const socket=await connect(endpoints(device.runtime!,id).vnc);socket.destroy();
   await manager.dispose();assert.equal(await processState(device.runtime!),'running','Extension disposal must not stop VM');
   const cleanupManager=new DeviceManager(()=>settings,e=>errors.push(String(e)));await cleanupManager.start();await new DeviceControl(cleanupManager,()=>settings).run('stop',id);await cleanupManager.refresh();assert.equal(cleanupManager.devices[0].state,'stopped');await cleanupManager.dispose();
   const unchanged=(await baseline.devices()).filter(d=>d.runtime).map(d=>d.runtime!.pid);assert.deepEqual(unchanged,original.filter(d=>d.runtime).map(d=>d.runtime!.pid));
   const report={disposableDevice:true,start:first,restart:second,duplicateStartPrevented:true,previousBootLogs:true,disposePreservedVM:true,stop:true,originalVMsUnchanged:true,hardwareKey:key?.qcode??'profile has no keys',errors};
   await fs.writeFile('.local/lifecycle-validation.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{
   await manager.dispose();
   const lib=await MirageLibrary.open(settings);const live=(await lib.devices()).find(d=>d.runtime);
   if(live?.runtime){const q=await QmpClient.open(endpoints(live.runtime,live.id).qmpAux!);await q.execute('quit').catch(()=>{});q.dispose();await delay(500);}
   await fs.rm(root,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
