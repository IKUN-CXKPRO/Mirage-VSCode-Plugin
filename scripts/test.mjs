import {build} from 'esbuild';
import {readdir,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
await mkdir('.test-build',{recursive:true});
const files=(await readdir('tests')).filter(f=>f.endsWith('.test.ts')).map(f=>'tests/'+f);
await build({entryPoints:files,outdir:'.test-build',bundle:true,platform:'node',target:'node22',external:['vscode'],format:'cjs'});
const result=spawnSync(process.execPath,['--test',...files.map(f=>'.test-build/'+f.split('/').at(-1).replace('.ts','.js'))],{stdio:'inherit'});process.exit(result.status??1);
