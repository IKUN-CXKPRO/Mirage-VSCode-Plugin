import {mkdir,readFile} from 'node:fs/promises';
import {createVSIX} from '@vscode/vsce';
await mkdir('dist',{recursive:true});
const {version}=JSON.parse(await readFile('package.json','utf8'));
await createVSIX({packagePath:`dist/mirage-vscode-${version}.vsix`,dependencies:false,rewriteRelativeLinks:false,allowMissingRepository:true});
