import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const rootDir = path.resolve(import.meta.dirname, '..');
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(distDir, 'assets');
const outFile = path.join(rootDir, 'public', 'alpenflug.html');

// Ensure fresh production build (skip copying stale public/alpenflug.html into itself)
if (fs.existsSync(outFile)) {
  fs.unlinkSync(outFile);
}

execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });

const htmlPath = path.join(distDir, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

const assetFiles = fs.readdirSync(assetsDir);
const cssFiles = assetFiles.filter((f) => f.endsWith('.css')).sort();
const jsFiles = assetFiles.filter((f) => f.endsWith('.js')).sort();

if (cssFiles.length === 0 || jsFiles.length === 0) {
  throw new Error(`Expected built CSS and JS assets in ${assetsDir}`);
}

let cssBundle = cssFiles
  .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8'))
  .join('\n')
  .replace(/<\/style/gi, '<\\/style');

// Inline bundled fonts as data URIs so the single HTML has no external local references
cssBundle = cssBundle.replace(/url\((\/?assets\/[^)]+\.(?:woff2?|ttf|otf))\)/g, (match, assetPath) => {
  const fontFile = path.join(distDir, assetPath.replace(/^\//, ''));
  if (!fs.existsSync(fontFile)) return match;
  const mime = fontFile.endsWith('.woff2') ? 'font/woff2' : fontFile.endsWith('.woff') ? 'font/woff' : 'font/ttf';
  return `url(data:${mime};base64,${fs.readFileSync(fontFile).toString('base64')})`;
});

const jsBundle = jsFiles
  .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8'))
  .join('\n')
  .replace(/<\/script/gi, '<\\/script');

const shimPath = path.join(rootDir, 'scripts', 'standalone-server-shim.js');
const serverShim = fs.existsSync(shimPath)
  ? fs.readFileSync(shimPath, 'utf8').replace(/<\/script/gi, '<\\/script')
  : '';

// Remove external asset tags emitted by Vite
html = html.replace(/<script\b[^>]*\bsrc="\/assets\/[^"]+\.js"[^>]*><\/script>\s*/gi, '');
html = html.replace(/<link\b[^>]*\bhref="\/assets\/[^"]+\.css"[^>]*>\s*/gi, '');

// Inline CSS in <head> using a replacer function to avoid '$' special patterns
html = html.replace('</head>', () => `    <style>\n${cssBundle}\n    </style>\n  </head>`);

// Inline embedded server shim + app JS right before </body> so #root is guaranteed present
html = html.replace(
  '</body>',
  () =>
    `${serverShim ? `    <script>\n${serverShim}\n    </script>\n` : ''}    <script type="module">\n${jsBundle}\n    </script>\n  </body>`
);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html, 'utf8');

const sizeKb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`Standalone HTML erstellt: ${outFile} (${sizeKb} kB)`);
console.log(`Inlined CSS: ${cssFiles.join(', ')}`);
console.log(`Inlined JS:  ${jsFiles.join(', ')}`);
