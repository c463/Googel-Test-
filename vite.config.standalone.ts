import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Builds the complete ALPENFLUG app into ONE self-contained HTML file:
 * JS, CSS and favicon are inlined, no external local assets remain.
 */
function singleFilePlugin(): Plugin {
  return {
    name: 'single-file-inline',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlName = Object.keys(bundle).find((f) => f.endsWith('.html'));
      if (!htmlName) return;
      const htmlAsset = bundle[htmlName];
      if (htmlAsset.type !== 'asset') return;
      let html =
        typeof htmlAsset.source === 'string'
          ? htmlAsset.source
          : Buffer.from(htmlAsset.source).toString('utf8');

      const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      // Inline CSS
      for (const [fileName, item] of Object.entries(bundle)) {
        if (fileName === htmlName) continue;
        if (item.type === 'asset' && fileName.endsWith('.css')) {
          const css = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
          const re = new RegExp(`<link[^>]*href="[^"]*${escapeRe(fileName)}"[^>]*>`);
          html = html.replace(re, () => `<style>\n${css}\n</style>`);
          delete bundle[fileName];
        }
      }

      // Inline JS chunks
      for (const [fileName, item] of Object.entries(bundle)) {
        if (fileName === htmlName) continue;
        if (item.type === 'chunk' && fileName.endsWith('.js')) {
          const code = item.code.replace(/<\/script/gi, '<\\/script');
          const re = new RegExp(`<script[^>]*src="[^"]*${escapeRe(fileName)}"[^>]*></script>`);
          html = html.replace(re, () => `<script type="module">\n${code}\n</script>`);
          delete bundle[fileName];
        }
      }

      const pub = path.resolve(import.meta.dirname, 'public');
      const dataUri = (file: string, mime: string) =>
        `data:${mime};base64,${fs.readFileSync(path.join(pub, file)).toString('base64')}`;

      // Inline icons as data URIs
      if (fs.existsSync(path.join(pub, 'favicon.svg'))) {
        html = html.replace(/href="\/favicon\.svg"/g, `href="${dataUri('favicon.svg', 'image/svg+xml')}"`);
      }
      if (fs.existsSync(path.join(pub, 'favicon.ico'))) {
        html = html.replace(/href="\/favicon\.ico"/g, `href="${dataUri('favicon.ico', 'image/x-icon')}"`);
      }
      if (fs.existsSync(path.join(pub, 'apple-touch-icon.png'))) {
        html = html.replace(
          /href="\/apple-touch-icon\.png"/g,
          `href="${dataUri('apple-touch-icon.png', 'image/png')}"`
        );
      }

      // Inline manifest (including icons) as data URI
      const manifestPath = path.join(pub, 'manifest.webmanifest');
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        manifest.icons = (manifest.icons ?? []).map((icon: { src: string; type?: string }) => {
          const file = path.basename(icon.src);
          const full = path.join(pub, file);
          if (!fs.existsSync(full)) return icon;
          return { ...icon, src: dataUri(file, icon.type || 'image/png') };
        });
        const manifestUri = `data:application/manifest+json;base64,${Buffer.from(JSON.stringify(manifest)).toString('base64')}`;
        html = html.replace(
          /<link rel="manifest" href="\/manifest\.webmanifest"\s*\/?>/,
          `<link rel="manifest" href="${manifestUri}" />`
        );
      }

      htmlAsset.source = html;
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), singleFilePlugin()],
  publicDir: false,
  base: './',
  build: {
    outDir: 'dist-single',
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 10_000,
  },
});
