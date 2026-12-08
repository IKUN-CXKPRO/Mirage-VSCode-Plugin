import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
await mkdir('out', {recursive:true});
await build({entryPoints:['src/extension.ts'],bundle:true,platform:'node',target:'node20',external:['vscode'],outfile:'out/extension.js',sourcemap:true});
await build({entryPoints:['webview/main.ts'],bundle:true,platform:'browser',target:'es2022',outfile:'out/webview.js',sourcemap:true});
await copyFile('webview/style.css','out/style.css');
