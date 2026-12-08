import {build} from 'esbuild';
import {runTests} from '@vscode/test-electron';
import path from 'node:path';
await build({entryPoints:['tests/extension.ts'],outfile:'.test-build/extension.js',platform:'node',bundle:true,external:['vscode']});
await runTests({vscodeExecutablePath:process.env.VSCODE_EXECUTABLE??'/Applications/Visual Studio Code.app/Contents/MacOS/Code',extensionDevelopmentPath:process.cwd(),extensionTestsPath:path.resolve('.test-build/extension.js'),launchArgs:['--user-data-dir='+path.resolve('.local/vscode-test-user-'+process.pid),'--extensions-dir='+path.resolve('.local/vscode-test-extensions'),'--disable-extensions','--skip-welcome','--skip-release-notes','--disable-workspace-trust']});
