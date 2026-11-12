// Bundles the editor page for the Android app. The Gradle build runs this with
// its generated-assets folder; `npm run build:android-web` alone writes to the
// default folder below, which the page tests use.
import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outdir = process.argv[2] ?? join(here, '../app/build/generated/editorAssets/editor');
mkdirSync(outdir, { recursive: true });

const common = { bundle: true, minify: true, logLevel: 'info', outdir };
await esbuild.build({
  ...common,
  entryPoints: { editor: join(here, 'main.ts') },
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
});
await esbuild.build({ ...common, entryPoints: { editor: join(here, 'android.css') } });
copyFileSync(join(here, 'index.html'), join(outdir, 'index.html'));
// Mermaid is loaded by the page only when a document has a diagram.
copyFileSync(createRequire(import.meta.url).resolve('mermaid/dist/mermaid.min.js'), join(outdir, 'mermaid.js'));
