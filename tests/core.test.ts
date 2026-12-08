import {test} from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {parseProfileMetadata,MirageLibrary,processState} from '../src/core/MirageLibrary';
import {socketOptions} from '../src/protocol/SocketTransport';
import {LogReader,AnsiText} from '../src/logs/LogReader';
test('source metadata parser reads arbitrary models and hardware keys',()=>{
  const [p]=parseProfileMetadata('static let future = DeviceProfile(id: "future42", name: "Test", screen: .init(width: 319, height: 777, shape: .circle), buttons: [.init(id: "a", title: "A", qcode: "pgup", placement: .left)])');
  assert.equal(p.screen.width,319);assert.equal(p.buttons[0].qcode,'pgup');assert.equal(parseProfileMetadata('static let malformed = DeviceProfile(id: "no")').length,0);
});
test('transport rejects arbitrary network hosts and invalid ports',()=>{
  assert.deepEqual(socketOptions('tcp:12345'),{host:'127.0.0.1',port:12345});
  for(const endpoint of ['tcp:0','tcp:65536','tcp:remote:5900','http://evil','unix:relative'])assert.throws(()=>socketOptions(endpoint));
});
test('process identity rejects stale records even if PID exists',async()=>{
  assert.equal(await processState({pid:process.pid,qemu:'/fake/qemu',startedAt:''}),'stopped');
});
test('library skips corrupt records, traversal references and non UUID folders',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'mirage-lib-test-'));
  try {
    const id='11111111-2222-3333-4444-555555555555';const dir=path.join(root,'Devices',id);await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(path.join(dir,'device.json'),JSON.stringify({id,name:'设备',profileID:'future',firmwareID:'../secret'}));
    await fs.mkdir(path.join(root,'Devices','bad'));await fs.writeFile(path.join(root,'Devices','bad','device.json'),'{}');
    const devices=await new MirageLibrary(root,new Map()).devices();assert.equal(devices.length,1);assert.equal(devices[0].firmwareVersion,'?');
  }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('UTF-8, ANSI chunk boundaries, pause, rotation, truncate and clear preserve offsets',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'mirage-log-test-')),file=path.join(root,'uart7.log');let text='';
  const reader=new LogReader(file,100,s=>text+=s);
  try {
    await fs.writeFile(file,'first\n');await reader.poll();assert.equal(text,'first\n');
    const bytes=Buffer.from('中文');await fs.appendFile(file,bytes.subarray(0,2));await reader.poll();assert.equal(text,'first\n');
    await fs.appendFile(file,bytes.subarray(2));await reader.poll();assert.equal(text,'first\n中文');
    await fs.appendFile(file,'\x1b[3');await reader.poll();await fs.appendFile(file,'1mred\x1b[0m');await reader.poll();assert.equal(text,'first\n中文red');
    reader.paused=true;await fs.appendFile(file,'paused');await reader.poll();assert.ok(!String(text).includes('paused'));reader.paused=false;await reader.poll();assert.ok(String(text).endsWith('paused'));
    await fs.rename(file,file+'.old');await fs.writeFile(file,'new\n');await reader.poll();assert.ok(String(text).endsWith('new\n'));
    await fs.writeFile(file,'x');await reader.poll();assert.ok(String(text).endsWith('x'));
    await fs.appendFile(file,'skip');await reader.clear();await reader.poll();assert.ok(!String(text).endsWith('skip'));
    await fs.appendFile(file,'tail');await reader.poll();assert.ok(String(text).endsWith('tail'));const last=text;await reader.poll();assert.equal(last,text);
  }finally{reader.dispose();await fs.rm(root,{recursive:true,force:true});}
});
test('ANSI OSC spanning reads is removed',()=>{const a=new AnsiText();assert.equal(a.write('a\x1b]0;title'),'a');assert.equal(a.write('\x1b'),'');assert.equal(a.write('\\b'),'b');});
