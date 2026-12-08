import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';
for(const name of ['verify-real','verify-lifecycle'])await build({entryPoints:['scripts/'+name+'.ts'],outfile:'.test-build/'+name+'.js',bundle:true,platform:'node',target:'node22'});
const kind=process.argv[2]==='lifecycle'?'lifecycle':'real';
const result=spawnSync(process.execPath,['.test-build/verify-'+kind+'.js'],{stdio:'inherit'});process.exit(result.status??1);
