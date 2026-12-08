import * as vscode from 'vscode';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
export async function run(){
  const extension=vscode.extensions.getExtension('ikun-cxkpro.mirage-vscode');assert.ok(extension);
  const api=await extension.activate();assert.ok(api.manager.devices.length>0,'Real Mirage devices must exist');
  const all=await vscode.commands.getCommands(true);for(const cmd of ['showSimulator','showDeviceLogs','captureScreenshot','restartDevice','connectAstroBox','installViaAstroBox','showAstroBoxQueue'])assert.ok(all.includes('mirage.'+cmd));
  await vscode.commands.executeCommand('mirage.simulator.focus');
  // Allow actual webview binary VNC and native OutputChannel discovery to initialize.
  const until=Date.now()+20000;
  while(Date.now()<until){if(api.view.lastFrame&&api.view.bridge?.sockets?.size>0&&api.logs.channels.size>0)break;await new Promise(r=>setTimeout(r,100));}
  assert.ok(api.view.bridge?.sockets?.size>0,'Webview must connect to a real VNC socket');
  assert.ok(api.view.lastFrame,'Browser Canvas must render a real framebuffer');
  const request='integration-capture';const png=vscode.Uri.file(require('node:path').resolve('.local/webview-frame.png'));await fs.rm(png.fsPath,{force:true});
  api.view.screenshot={request,uri:png,generation:api.view.generation};
  await api.view.view.webview.postMessage({type:'capture',request,generation:api.view.generation});
  for(let n=0;n<100;n++){if(await fs.stat(png.fsPath).catch(()=>undefined))break;await new Promise(r=>setTimeout(r,50));}
  assert.ok((await fs.stat(png.fsPath)).size>100);
  assert.ok(api.logs.channels.size>0,'Native log channels must exist');
  const running=api.manager.devices.filter((d:any)=>d.runtime);
  const waitFor=async(predicate:()=>boolean)=>{const end=Date.now()+10000;while(!predicate()&&Date.now()<end)await new Promise(r=>setTimeout(r,50));assert.ok(predicate());};
  if(running.length>1)for(let n=0;n<6;n++){
    const id=running[n%running.length].id;api.manager.select(id);
    await waitFor(()=>api.view.displayID===id&&!!api.view.lastFrame&&api.view.bridge?.sockets.size===1);
  }
  const html=api.view.view.webview.html;
  assert.ok(html.includes('id="astroboxPort"'));
  assert.ok(html.indexOf('id="astroboxPort"')<html.indexOf('<footer class="toolbar">'),'Port input belongs above the buttons');
  const config=vscode.workspace.getConfiguration('mirage'),previousUrl=config.inspect<string>('astrobox.apiUrl')?.globalValue;
  const currentGeneration=api.view.generation;
  try{
    await config.update('astrobox.apiUrl','',vscode.ConfigurationTarget.Global);
    assert.equal(api.view.astroBoxPort(),'10721','Blank configuration must show the actual default value');
    assert.match(api.view.html(api.view.view.webview),/id="astroboxPort"[^>]*value="10721"/);
    await api.view.receive({type:'setAstroBoxPort',port:19021});
    assert.equal(new URL(vscode.workspace.getConfiguration('mirage').get<string>('astrobox.apiUrl')!).port,'19021');
    await api.view.receive({type:'setAstroBoxPort',port:0});
    assert.equal(new URL(vscode.workspace.getConfiguration('mirage').get<string>('astrobox.apiUrl')!).port,'19021');
    assert.equal(api.view.generation,currentGeneration,'Changing AstroBox port must preserve the VNC connection');
  }finally{await config.update('astrobox.apiUrl',previousUrl,vscode.ConfigurationTarget.Global);}
  const before=api.manager.devices.filter((d:any)=>d.runtime).map((d:any)=>d.runtime.pid);
  await vscode.commands.executeCommand('workbench.action.closeSidebar');await waitFor(()=>!api.view.bridge);
  await api.manager.refresh();assert.deepEqual(api.manager.devices.filter((d:any)=>d.runtime).map((d:any)=>d.runtime.pid),before);
  await vscode.commands.executeCommand('mirage.simulator.focus');await waitFor(()=>!!api.view.lastFrame&&api.view.bridge?.sockets.size===1);
  const snapshot={switchCycles:running.length>1?6:0,hideReleasedVNC:true,reopenRestoredVNC:true,devices:api.manager.devices.length,running:api.manager.devices.filter((d:any)=>d.runtime).length,profileCount:api.manager.devices.filter((d:any)=>d.profile).length,nativeLogChannels:api.logs.channels.size,vncSockets:api.view.bridge.sockets.size,framebuffer:api.view.lastFrame,editorVersion:vscode.version};
  await fs.mkdir('.local',{recursive:true});await fs.writeFile('.local/extension-validation.json',JSON.stringify(snapshot,null,2));console.log('REAL EXTENSION VALIDATION',snapshot);
}
