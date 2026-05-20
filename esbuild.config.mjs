import esbuild from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const watch = process.argv.includes('--watch');

const entryPoints = {
  'background/index':       'src/background/index.ts',
  'content/jd-extractor':   'src/content/jd-extractor.ts',
  'content/greenhouse-filler': 'src/content/greenhouse-filler.ts',
  'panel/app':              'src/panel/app.ts',
};

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

const ctx = await esbuild.context({
  entryPoints,
  bundle: true,
  format: 'esm',
  target: 'chrome114',
  outdir: 'dist',
  sourcemap: true,
  logLevel: 'info',
});

await cp('manifest.json', 'dist/manifest.json');
await cp('src/panel/index.html', 'dist/panel/index.html');
await cp('src/panel/styles.css', 'dist/panel/styles.css');
await cp('icons', 'dist/icons', { recursive: true });
await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'dist/panel/pdf.worker.min.mjs');

if (watch) {
  await ctx.watch();
  console.log('esbuild watching...');
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
