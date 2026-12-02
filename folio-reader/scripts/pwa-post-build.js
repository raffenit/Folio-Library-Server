#!/usr/bin/env node
/**
 * Post-build script: injects PWA meta tags into dist/index.html,
 * copies public/ files into dist/, and version-injects the service worker
 * so each deployment gets a fresh cache and stale caches are cleaned up.
 */
const fs = require('fs');
const path = require('path');

const distDir = path.join(__dirname, '..', 'dist');
const publicDir = path.join(__dirname, '..', 'public');
const indexPath = path.join(distDir, 'index.html');
const swPath = path.join(distDir, 'sw.js');

const gitSha = (process.env.EXPO_PUBLIC_APP_GIT_SHA || process.env.APP_GIT_SHA || 'unknown').slice(0, 12);
const buildTimestamp = Date.now();
const buildId = `${gitSha}-${buildTimestamp}`;
const cacheName = `folio-${buildId}`;

// --- Copy public/ → dist/ (recursive) ---
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
      console.log(`Copied ${srcPath.replace(publicDir + path.sep, 'public/')} → dist/${destPath.replace(distDir + path.sep, '')}`);
    }
  }
}
copyDir(publicDir, distDir);

// --- Build the precache list from the emitted dist files ---
const precacheExtensions = new Set([
  '.html',
  '.js',
  '.css',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
]);
const skipExtensions = new Set(['.map']);
const skipNames = new Set(['.gitkeep']);

function collectPrecacheUrls(dir, basePath = '/') {
  const urls = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    const relativePath = basePath + entry.name;
    if (entry.isDirectory()) {
      urls.push(...collectPrecacheUrls(entryPath, relativePath + '/'));
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      if (skipNames.has(entry.name)) continue;
      if (precacheExtensions.has(ext) && !skipExtensions.has(ext)) {
        urls.push(relativePath);
      }
    }
  }
  return urls;
}

const appShell = Array.from(new Set(['/', '/index.html', '/manifest.json', ...collectPrecacheUrls(distDir)]));
appShell.sort();

// --- Patch sw.js with versioned cache name and precache list ---
if (fs.existsSync(swPath)) {
  let sw = fs.readFileSync(swPath, 'utf8');
  sw = sw
    .replace(/__FOLIO_CACHE_NAME__/g, cacheName)
    .replace(/__FOLIO_BUILD_ID__/g, buildId)
    .replace(/__FOLIO_APP_SHELL__/g, JSON.stringify(appShell, null, 2));
  fs.writeFileSync(swPath, sw);
  console.log(`Patched dist/sw.js: cache=${cacheName}, precache=${appShell.length} assets`);
} else {
  console.warn('pwa-post-build: dist/sw.js not found — service worker not patched');
}
// --- Patch index.html ---
let html = fs.readFileSync(indexPath, 'utf8');

// Ensure the <html> tag carries an inline background color for the earliest
// possible paint, even before the injected <style> is parsed. If the tag
// already has a style attribute, merge the background color into it.
html = html.replace(/<html([^>]*)>/i, (match, attrs) => {
  if (/style\s*=\s*["'][^"']*background-color/i.test(match)) {
    return match;
  }
  if (/style\s*=\s*["']/.test(attrs)) {
    return match.replace(/style\s*=\s*["']/, 'style="background-color:#0d0d12; ');
  }
  return `<html${attrs} style="background-color:#0d0d12">`;
});

const pwaTags = `
    <link rel="manifest" href="/manifest.json" />
    <meta name="theme-color" content="#0d0d12" />
    <meta name="color-scheme" content="dark" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=Roboto:wght@400;500;700&family=Poppins:wght@400;500;600;700&family=Mulish:wght@400;500;700&display=swap" />
    <style data-folio-fonts>
      @font-face { font-family: 'OpenDyslexic'; src: local('OpenDyslexic'), url('/fonts/OpenDyslexic-Regular.otf') format('opentype'); font-weight: normal; font-style: normal; }
      @font-face { font-family: 'OpenDyslexic'; src: local('OpenDyslexic'), url('/fonts/OpenDyslexic-Bold.otf') format('opentype'); font-weight: bold; font-style: normal; }
      @font-face { font-family: 'Bookerly'; src: local('Bookerly'), url('/fonts/Bookerly.ttf') format('truetype'); font-weight: normal; font-style: normal; }
      @font-face { font-family: 'Bookerly'; src: local('Bookerly'), url('/fonts/Bookerly Bold.ttf') format('truetype'); font-weight: bold; font-style: normal; }
      @font-face { font-family: 'Caroni'; src: local('Caroni'), url('/fonts/Caroni-Regular.otf') format('opentype'); font-weight: normal; font-style: normal; }
      html, body, #root { background-color: #0d0d12; }
      body { margin: 0; padding: 0; }
    </style>`;

const swScript = `
  <script>
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js');
      });
    }
  </script>`;

// Inject PWA tags before </head>
html = html.replace('</head>', `${pwaTags}\n  </head>`);

// Inject SW registration before </body>
html = html.replace('</body>', `${swScript}\n</body>`);

// Inject a static splash inside #root so the first paint is branded dark
// instead of a blank flash. React's createRoot replaces #root's children on mount.
const splash = `
    <div style="position:fixed;inset:0;background:#0d0d12;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;z-index:99999;">
      <img src="/assets/folio-logo-splash.png" width="96" height="96" alt="Folio" />
      <div style="color:#e8e6df;font-family:Georgia,'Times New Roman',serif;font-size:28px;letter-spacing:0.5px;">Folio</div>
    </div>`;
const rootOpen = html.match(/<div id="root">/);
if (rootOpen) {
  html = html.replace('<div id="root">', `<div id="root">${splash}`);
} else {
  console.warn('pwa-post-build: could not find <div id="root"> — splash not injected');
}

fs.writeFileSync(indexPath, html);
console.log('Patched dist/index.html with PWA meta tags, SW registration, and splash screen');
