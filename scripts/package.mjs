import {mkdir} from 'node:fs/promises';
import {createVSIX} from '@vscode/vsce';
await mkdir('dist',{recursive:true});
await createVSIX({packagePath:'dist/mirage-vscode-0.1.0.vsix',dependencies:false});
