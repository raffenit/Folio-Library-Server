#!/usr/bin/env node
/**
 * Post-build script: injects PWA meta tags into dist/index.html
 * and copies public/ files into dist/.
 */
const fs = require('fs');
const path = require('path');

const distDir = path.join(__dirname, '..', 'dist');
const publicDir = path.join(__dirname, '..', 'public');
const indexPath = path.join(distDir, 'index.html');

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

// --- Patch index.html ---
let html = fs.readFileSync(indexPath, 'utf8');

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
    <div style="position:fixed;inset:0;background:#0d0d12;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;">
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
