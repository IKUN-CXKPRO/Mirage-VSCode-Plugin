import {build} from 'esbuild';
import {runTests} from '@vscode/test-electron';
import path from 'node:path';
await build({entryPoints:['tests/astrobox-extension.ts'],outfile:'.test-build/astrobox-extension.js',platform:'node',bundle:true,external:['vscode']});
await runTests({vscodeExecutablePath:process.env.VSCODE_EXECUTABLE??'/Applications/Visual Studio Code.app/Contents/MacOS/Code',extensionDevelopmentPath:process.cwd(),extensionTestsPath:path.resolve('.test-build/astrobox-extension.js'),launchArgs:['--user-data-dir='+path.resolve('.local/astrobox-test-user'),'--extensions-dir='+path.resolve('.local/vscode-test-extensions'),'--disable-extensions','--skip-welcome','--skip-release-notes','--disable-workspace-trust']});
