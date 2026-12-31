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

      // Inline favicon as data URI
      const faviconPath = path.resolve(import.meta.dirname, 'public/favicon.svg');
      if (fs.existsSync(faviconPath)) {
        const svg = fs.readFileSync(faviconPath, 'utf8');
        const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
        html = html.replace(/href="\/favicon\.svg"/g, `href="${dataUri}"`);
      }

      // Remove references to external icon files so the single file has zero 404s
      html = html.replace(/<link rel="apple-touch-icon"[^>]*>\s*/g, '');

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
