import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import {Device,Profile,Runtime,Settings} from './models';
import {exec,expand,sourceRoot,cliPath} from '../services/MirageCLI';
export async function readJSON(file:string):Promise<any> {try {return JSON.parse(await fs.readFile(file,'utf8'));} catch {return undefined;}}
export async function libraryRoot(s:Settings):Promise<string> {
  if(s.libraryPath) return path.resolve(expand(s.libraryPath));
  if(process.env.MIRAGE_LIBRARY) return path.resolve(expand(process.env.MIRAGE_LIBRARY));
  const cli=await cliPath(s,await sourceRoot(s));
  if(cli) {const r=await exec(cli,['library'],{timeout:5000}).catch(()=>({stdout:''})); if(r.stdout.trim()) return r.stdout.trim();}
  if(process.platform==='darwin') {
    const r=await exec('/usr/bin/defaults',['read','moe.astralsight.mirage','LibraryPath'],{timeout:3000}).catch(()=>({stdout:''}));
    if(r.stdout.trim()) return r.stdout.trim();
    return path.join(os.homedir(),'Library/Application Support/Mirage');
  }
  if(process.platform==='win32') return path.join(process.env.LOCALAPPDATA??path.join(os.homedir(),'AppData/Local'),'Mirage');
  return path.join(process.env.XDG_DATA_HOME??path.join(os.homedir(),'.local/share'),'Mirage');
}
// Parse only literal hardware metadata; never evaluate Swift or copy implementation.
export function parseProfileMetadata(source:string):Profile[] {
  const profiles:Profile[]=[];
  for(const block of source.split(/static let \w+\s*=\s*DeviceProfile\(/).slice(1)) {
    const id=block.match(/\bid:\s*"([^"]+)"/)?.[1];
    const name=block.match(/\bname:\s*"([^"]+)"/)?.[1];
    const screen=block.match(/screen:\s*\.init\(width:\s*(\d+),\s*height:\s*(\d+),\s*shape:\s*\.(\w+)(?:,\s*cornerRadius:\s*([\d.]+))?\)/);
    const buttons=block.match(/buttons:\s*\[([\s\S]*?)\]/)?.[1];
    if(!id||!name||!screen||buttons===undefined) continue;
    profiles.push({id,name,screen:{width:+screen[1],height:+screen[2],shape:screen[3],cornerRadius:+(screen[4]??0)},buttons:[...buttons.matchAll(/\.init\(id:\s*"([^"]+)",\s*title:\s*"([^"]+)",\s*qcode:\s*"([^"]+)"/g)].map(m=>({id:m[1],title:m[2],qcode:m[3]}))});
  }
  return profiles;
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function processState(r:Runtime):Promise<'running'|'stopped'|'unknown'> {
  if(!Number.isInteger(r.pid)||r.pid<1||typeof r.qemu!=='string') return 'stopped';
  try {process.kill(r.pid,0);} catch(e:any) {return e.code==='ESRCH'?'stopped':'unknown';}
  try {
    let executable:string;let commandLine='';
    if(process.platform==='linux') {executable=await fs.readlink(`/proc/${r.pid}/exe`);commandLine=(await fs.readFile(`/proc/${r.pid}/cmdline`,'utf8')).replace(/\0/g,' ');}
    else if(process.platform==='win32') {
      const result=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${r.pid} -ErrorAction Stop).Path`],{timeout:3000}); executable=result.stdout.trim();
    } else {
      const result=await exec('/bin/ps',['-p',String(r.pid),'-o','comm='],{timeout:3000}); executable=result.stdout.trim();
      commandLine=(await exec('/bin/ps',['-p',String(r.pid),'-o','args='],{timeout:3000})).stdout;
    }
    if(commandLine&&r.endpoints?.vnc&&!commandLine.includes(r.endpoints.vnc))return 'stopped';
    const norm=(p:string)=>process.platform==='win32'?p.toLowerCase():p;
    return /qemu/i.test(path.basename(executable)) && norm(executable)===norm(r.qemu) ? 'running':'stopped';
  } catch {return 'unknown';}
}
export function endpoints(r:Runtime,id:string):{vnc:string;qmpAux?:string} {
  if(r.endpoints) return r.endpoints;
  if(process.platform==='win32') throw new Error('Runtime record has no TCP endpoints; update Mirage.');
  const dir=path.join(os.tmpdir(),`mirage-${id.slice(0,8).toLowerCase()}`);
  return {vnc:`unix:${path.join(dir,'vnc.sock')}`,qmpAux:`unix:${path.join(dir,'qmp-aux.sock')}`};
}
export class MirageLibrary {
  constructor(public root:string,private profiles:Map<string,Profile>) {}
  static async open(s:Settings) {
    const root=await libraryRoot(s), source=await sourceRoot(s);
    const profiles=new Map<string,Profile>();
    if(source) {
      const text=await fs.readFile(path.join(source,'Packages/MirageKit/Sources/MirageKit/Models/DeviceProfile.swift'),'utf8').catch(()=>'');
      for(const p of parseProfileMetadata(text)) profiles.set(p.id,p);
    }
    for(const name of await fs.readdir(path.join(root,'Profiles')).catch(()=>[])) {
      if(!name.endsWith('.json')) continue;
      const p=await readJSON(path.join(root,'Profiles',name));
      if(p&&typeof p.id==='string'&&p.screen&&Array.isArray(p.buttons)) profiles.set(p.id,p);
    }
    return new MirageLibrary(root,profiles);
  }
  async devices():Promise<Device[]> {
    const dirs=await fs.readdir(path.join(this.root,'Devices')).catch(()=>[]);
    const out=await Promise.all(dirs.filter(d=>UUID.test(d)).map(async (dir):Promise<Device|undefined>=>{
      const directory=path.join(this.root,'Devices',dir);
      const raw=await readJSON(path.join(directory,'device.json'));
      if(!raw||typeof raw.id!=='string'||raw.id.toLowerCase()!==dir.toLowerCase()||typeof raw.name!=='string') return;
      const firmware=typeof raw.firmwareID==='string'&&path.basename(raw.firmwareID)===raw.firmwareID?await readJSON(path.join(this.root,'Firmwares',raw.firmwareID,'firmware.json')):undefined;
      const runtime:Runtime|undefined=await readJSON(path.join(directory,'runtime.json'));
      const state=runtime?await processState(runtime):'stopped';
      return {id:raw.id,name:raw.name,profileID:raw.profileID,profile:this.profiles.get(raw.profileID),directory,firmwareVersion:firmware?.version??'?',runtime:state==='running'?runtime:undefined,state} satisfies Device;
    }));
    return out.filter((d):d is Device=>!!d).sort((a,b)=>a.name.localeCompare(b.name));
  }
}
