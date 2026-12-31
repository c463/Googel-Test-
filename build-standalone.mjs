/**
 * Baut die komplette ALPENFLUG-App als EINE eigenständige HTML-Datei
 * (standalone/alpenflug.html) und bündelt den Server inkl. aller
 * Abhängigkeiten zu standalone/server.mjs.
 *
 * Aufruf: npm run build:standalone
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.dirname(new URL(import.meta.url).pathname);
process.chdir(root);

console.log('1/3 Single-File-HTML bauen ...');
execSync('npx vite build --config vite.config.standalone.ts', { stdio: 'inherit' });

const standaloneDir = path.join(root, 'standalone');
fs.mkdirSync(standaloneDir, { recursive: true });
fs.copyFileSync(
  path.join(root, 'dist-single', 'index.html'),
  path.join(standaloneDir, 'alpenflug.html')
);
// Kopie als index.html + Sidecar-Assets (OG-Bild, Icons) + Upload-Zip für IONOS Webhosting
fs.copyFileSync(
  path.join(root, 'dist-single', 'index.html'),
  path.join(standaloneDir, 'index.html')
);
const sidecarAssets = [
  'og-image.png',
  'favicon.ico',
  'favicon.svg',
  'apple-touch-icon.png',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-192.png',
  'icon-maskable-512.png',
];
for (const file of sidecarAssets) {
  const src = path.join(root, 'public', file);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(standaloneDir, file));
}
try {
  execSync(`zip -9 -q ionos-webhosting.zip index.html ${sidecarAssets.filter((f) => fs.existsSync(path.join(standaloneDir, f))).join(' ')}`, {
    cwd: standaloneDir,
    stdio: 'inherit',
  });
} catch {
  console.warn('Hinweis: zip konnte nicht erstellt werden (optional).');
}

console.log('2/3 Server bündeln ...');
await build({
  entryPoints: [path.join(root, 'standalone-server.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: path.join(standaloneDir, 'server.mjs'),
  banner: {
    js: "import { createRequire as __createRequire } from 'module'; const require = __createRequire(import.meta.url);",
  },
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'info',
});

console.log('3/3 Fertig:');
console.log('  ', path.join(standaloneDir, 'alpenflug.html'));
console.log('  ', path.join(standaloneDir, 'server.mjs'));
console.log('Start: node standalone/server.mjs  ->  http://localhost:3000');
