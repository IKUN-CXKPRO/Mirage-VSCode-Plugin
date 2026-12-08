// Opt-in: requires human approval in AstroBox; never enqueues an install on a user device.
import * as vscode from 'vscode';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as assert from 'node:assert/strict';
export async function run(){
  const extension=vscode.extensions.getExtension('ikun-cxkpro.mirage-vscode');assert.ok(extension);
  const api=await extension.activate();
  console.log('ASTROBOX: approve Mirage for VS Code pairing in AstroBox if prompted.');
  await api.astrobox.connect();const client=api.astrobox.client;assert.ok(client);
  const devices=await client.devices();const queue=await client.queue();
  const fixture=path.resolve('.local/astrobox-upload-verification.txt');await fs.mkdir(path.dirname(fixture),{recursive:true});await fs.writeFile(fixture,'Mirage AstroBox API upload verification; never install.\n');
  if(devices.every((d:any)=>d.connectionState!=='connected'))await assert.rejects(()=>api.astrobox.install(vscode.Uri.file(fixture)),/Connect the target|请先/);
  let upload:string|undefined;
  try{upload=await client.upload(fixture);assert.ok(upload);}
  finally{if(upload)await client.removeUpload(upload);await fs.rm(fixture,{force:true});}
  const report={paired:true,deviceCount:devices.length,connectedDevices:devices.filter((d:any)=>d.connectionState==='connected').length,queueRead:Array.isArray(queue.devices),fileUploadAndDelete:true,installationEnqueued:false};
  await fs.writeFile('.local/astrobox-validation.json',JSON.stringify(report,null,2));console.log('ASTROBOX REAL VALIDATION',report);
}
