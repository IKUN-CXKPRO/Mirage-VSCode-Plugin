import * as vscode from 'vscode';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
export async function run(){
  const extension=vscode.extensions.getExtension('ikun-cxkpro.mirage-vscode');assert.ok(extension);
  const api=await extension.activate();assert.ok(api.manager.devices.length>0,'Real Mirage devices must exist');
  const all=await vscode.commands.getCommands(true);for(const cmd of ['showSimulator','showDeviceLogs','captureScreenshot','restartDevice'])assert.ok(all.includes('mirage.'+cmd));
  await vscode.commands.executeCommand('mirage.simulator.focus');
  // Allow actual webview binary VNC and native OutputChannel discovery to initialize.
  const until=Date.now()+20000;
  while(Date.now()<until){if(api.view.bridge?.sockets?.size>0&&api.logs.channels.size>0)break;await new Promise(r=>setTimeout(r,100));}
  assert.ok(api.view.bridge?.sockets?.size>0,'Webview must connect to a real VNC socket');
  assert.ok(api.logs.channels.size>0,'Native log channels must exist');
  const snapshot={devices:api.manager.devices.length,running:api.manager.devices.filter((d:any)=>d.runtime).length,profileCount:api.manager.devices.filter((d:any)=>d.profile).length,nativeLogChannels:api.logs.channels.size,vncSockets:api.view.bridge.sockets.size,editorVersion:vscode.version};
  await fs.mkdir('.local',{recursive:true});await fs.writeFile('.local/extension-validation.json',JSON.stringify(snapshot,null,2));console.log('REAL EXTENSION VALIDATION',snapshot);
}
