import { build } from 'esbuild';
const common = { bundle: true, minify: true, logLevel: 'info', legalComments: 'none' };
await Promise.all([
  build({ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'],
    // El SDK es ESM y usa import.meta.url; en CommonJS hay que dárselo.
    define: { 'import.meta.url': '__importMetaUrl' }, banner: { js: 'const __importMetaUrl=require("url").pathToFileURL(__filename).href;' } }),
  build({ ...common, entryPoints: ['src/webview/main.ts'], outfile: 'dist/webview.js', platform: 'browser', format: 'iife', target: 'chrome120' }),
]);
