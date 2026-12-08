import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {access} from 'node:fs/promises';
import {constants} from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {Settings} from '../core/models';
export const exec = promisify(execFile);
export const expand = (p:string) => p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(),p.slice(2)) : p;
export async function exists(p:string) {try {await access(p); return true;} catch {return false;}}
export async function sourceRoot(settings:Settings):Promise<string|undefined> {
  if(settings.sourcePath) return expand(settings.sourcePath);
  if(process.platform==='darwin') {
    const found=await exec('/usr/bin/mdfind',['kMDItemCFBundleIdentifier == "moe.astralsight.mirage"'],{timeout:3000}).catch(()=>({stdout:''}));
    for(const app of [...found.stdout.trim().split('\n'),'/Applications/Mirage.app']) {
      if(!app) continue;
      const result=await exec('/usr/bin/plutil',['-extract','MirageSourceRoot','raw',path.join(app,'Contents/Info.plist')],{timeout:3000}).catch(()=>({stdout:''}));
      if(result.stdout.trim()) return result.stdout.trim();
    }
  }
  return process.env.MIRAGE_SOURCE;
}
export async function cliPath(settings:Settings,source?:string):Promise<string|undefined> {
  if(settings.cliPath) return expand(settings.cliPath);
  const name=process.platform==='win32'?'miragectl.exe':'miragectl';
  for(const dir of (process.env.PATH??'').split(path.delimiter)) {
    const p=path.join(dir,name); try {await access(p,process.platform==='win32'?constants.F_OK:constants.X_OK); return p;} catch {}
  }
  if(source) for(const suffix of ['.scratch/kit-build/out/Products/Debug','.build/debug','Packages/MirageKit/.build/release','Packages/MirageKit/.build/debug']) {
    const p=path.join(source,suffix,name); if(await exists(p)) return p;
  }
}
export async function runCLI(settings:Settings,library:string,args:string[]) {
  const cli=await cliPath(settings,await sourceRoot(settings));
  if(!cli) throw new Error('miragectl was not found. Set mirage.cliPath or build MirageKit miragectl. / 未找到 miragectl。');
  return exec(cli,args,{env:{...process.env,MIRAGE_LIBRARY:library,...(settings.executablePath?{MIRAGE_QEMU:expand(settings.executablePath)}:{})},timeout:180000,maxBuffer:2*1024*1024});
}
