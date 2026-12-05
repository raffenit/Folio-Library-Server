const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 80;
const STATIC_DIR = '/usr/share/nginx/html';

// Internal Docker addresses for server-side cover uploads. The browser sees
// localhost:8050/81, but inside the container those must resolve to services.
const KAVITA_INTERNAL_URL = process.env.KAVITA_INTERNAL_URL || 'http://kavita:5000';
const INTERNAL_SERVICE_MAP = {
  '8050': { host: 'kavita', port: '5000' },
  '81':   { host: 'audiobookshelf', port: '80' },
  '9000': { host: 'webhook-server', port: '9000' },
};

// Translate localhost/127.0.0.1 URLs to internal Docker service addresses.
function translateInternalUrl(parsed) {
  if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
    const port = parsed.port || '80';
    const svc = INTERNAL_SERVICE_MAP[port];
    if (svc) {
      parsed.hostname = svc.host;
      parsed.port = svc.port;
      parsed.host = `${svc.host}:${svc.port}`;
    }
  }
  return parsed;
}

// MIME types for static files
const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

function serveHtml(res, filePath, cacheControl = 'no-cache, no-store, must-revalidate') {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(500);
      res.end('Server error');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html',
      'Cache-Control': cacheControl,
    });
    res.end(data);
  });
}

function serveStaticFile(res, filePath, pathname) {
  // The service worker and manifest must always be fresh so the browser
  // notices updates. Handle them before the generic static path.
  if (pathname === '/sw.js' || pathname === '/manifest.json') {
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': pathname === '/sw.js' ? 'application/javascript' : 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      });
      res.end(data);
    });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        // File not found - serve index.html for SPA routing
        serveHtml(res, path.join(STATIC_DIR, 'index.html'));
      } else {
        res.writeHead(500);
        res.end('Server error');
      }
      return;
    }

    const headers = { 'Content-Type': contentType };
    if (ext.match(/\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|otf)$/)) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    }

    res.writeHead(200, headers);
    res.end(data);
  });
}

function handleProxy(req, res) {
  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  let targetUrl = parsedUrl.searchParams.get('url');

  if (!targetUrl) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Missing url parameter' }));
    return;
  }

  // Double-decode in case URL got double-encoded
  if (targetUrl.includes('%3A') || targetUrl.includes('%2F')) {
    targetUrl = decodeURIComponent(targetUrl);
  }

  console.log(`[Proxy] ${req.method} ${targetUrl}`);
  console.log(`[Proxy] Incoming headers:`, JSON.stringify(req.headers, null, 2));

  const target = url.parse(targetUrl);

  // Translate localhost/127.0.0.1 to internal Docker service names.
  // The frontend uses localhost (browser perspective), but inside the
  // Docker container localhost means the container itself.
  translateInternalUrl(target);

  const isHttps = target.protocol === 'https:';
  const transport = isHttps ? https : http;

  const options = {
    hostname: target.hostname,
    port: target.port || (isHttps ? 443 : 80),
    path: target.path,
    method: req.method,
    headers: {
      ...req.headers,
      host: target.host,
    },
  };

  // Clean up headers that might cause issues
  delete options.headers['accept-encoding'];
  delete options.headers['connection'];
  delete options.headers['origin'];
  delete options.headers['referer'];
  
  console.log(`[Proxy] Outgoing headers to target:`, JSON.stringify(options.headers, null, 2));

  const proxyReq = transport.request(options, (proxyRes) => {
    // Add CORS headers
    const headers = {
      ...proxyRes.headers,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    };

    // Log non-200 responses for debugging
    if (proxyRes.statusCode >= 400) {
      let body = '';
      proxyRes.on('data', chunk => body += chunk);
      proxyRes.on('end', () => {
        console.error(`[Proxy Error] ${proxyRes.statusCode} from ${targetUrl}`);
        console.error(`[Proxy Error] Response: ${body.substring(0, 500)}`);
        res.writeHead(proxyRes.statusCode, headers);
        res.end(body);
      });
    } else {
      const contentType = proxyRes.headers['content-type'] || '';
      // Covers are the main scroll-flicker source: the service worker bypasses
      // the proxy, so without explicit caching every remount refetches them.
      // 1h is short enough that metadata cover changes still propagate.
      if (contentType.startsWith('image/')) {
        headers['Cache-Control'] = 'public, max-age=3600';
      }
      // Kavita's reader endpoints send Content-Disposition: attachment plus
      // frame-blocking headers (X-Frame-Options / CSP frame-ancestors 'none'),
      // which makes browsers download the file instead of rendering it in the
      // reader iframe. Strip them so PDFs/CBZ pages display inline.
      if (target.path && target.path.startsWith('/api/Reader/')) {
        delete headers['content-disposition'];
        delete headers['x-frame-options'];
        delete headers['content-security-policy'];
      }
      res.writeHead(proxyRes.statusCode, headers);
      proxyRes.pipe(res);
    }
  });

  proxyReq.on('error', (err) => {
    console.error('[Proxy Error]', err.message);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Proxy failed', message: err.message }));
  });

  req.pipe(proxyReq);
}

function handleOptions(req, res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Content-Length': 0,
  });
  res.end();
}

// ── Cover upload proxies ──────────────────────────────────────────────────────
// The browser can't fetch arbitrary image hosts or POST multipart to the
// backend servers directly, so these endpoints fetch the image server-side
// and forward it to Kavita/ABS. (Ported from scripts/preview-server.js, which
// only ran in local dev — the deployed container had no equivalent, so cover
// uploads failed with a bogus "HTTP 200" SPA-fallback response.)

// Fetch a URL, following redirects, and return a full data URL
function fetchDataUrl(imageUrl, redirectCount = 0) {
  if (redirectCount > 5) return Promise.reject(new Error('Too many redirects'));
  return new Promise((resolve, reject) => {
    const mod = imageUrl.startsWith('https') ? https : http;
    const req = mod.get(imageUrl, { headers: { 'User-Agent': 'KavitaReader/1.0' } }, (res) => {
      if ((res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location) {
        res.resume();
        resolve(fetchDataUrl(res.headers.location, redirectCount + 1));
        return;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`Image fetch returned ${res.statusCode}`));
        return;
      }
      const contentType = res.headers['content-type'] || 'image/jpeg';
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const b64 = Buffer.concat(chunks).toString('base64');
        resolve(`data:${contentType};base64,${b64}`);
      });
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

// Helper to fetch image as binary buffer
function fetchImageBuffer(imageUrl, redirectCount = 0) {
  if (redirectCount > 5) return Promise.reject(new Error('Too many redirects'));
  return new Promise((resolve, reject) => {
    const mod = imageUrl.startsWith('https') ? https : http;
    const req = mod.get(imageUrl, { headers: { 'User-Agent': 'Folio/1.0' } }, (res) => {
      if ((res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location) {
        res.resume();
        resolve(fetchImageBuffer(res.headers.location, redirectCount + 1));
        return;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`Image fetch returned ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

// POST /cover-proxy — fetch image server-side, upload to Kavita
async function handleCoverProxy(req, res) {
  try {
    const { seriesId, imageUrl, token, apiKey } = JSON.parse(await readBody(req));
    console.log(`[cover-proxy] seriesId=${seriesId} imageUrl=${imageUrl}`);

    const dataUrl = await fetchDataUrl(imageUrl);
    const rawBase64 = dataUrl.slice(dataUrl.indexOf('base64,') + 'base64,'.length);
    const payload = JSON.stringify({ id: seriesId, url: rawBase64, fromBase64: true, lockCover: true });

    const kavita = new URL(KAVITA_INTERNAL_URL);
    const uploadPath = '/api/Upload/series' + (apiKey ? `?apiKey=${encodeURIComponent(apiKey)}` : '');
    const options = {
      hostname: kavita.hostname,
      port: Number(kavita.port) || 80,
      path: uploadPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      },
    };
    const transport = kavita.protocol === 'https:' ? https : http;
    const proxyReq = transport.request(options, (proxyRes) => {
      let respBody = '';
      proxyRes.on('data', c => { respBody += c; });
      proxyRes.on('end', () => {
        console.log(`[cover-proxy] Kavita responded: ${proxyRes.statusCode} — ${respBody.substring(0, 200)}`);
        const ok = proxyRes.statusCode >= 200 && proxyRes.statusCode < 300;
        res.writeHead(ok ? 200 : proxyRes.statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: proxyRes.statusCode, ok, body: respBody }));
      });
    });
    proxyReq.on('error', (err) => {
      console.error('[cover-proxy] request error:', err.message);
      res.writeHead(502);
      res.end(JSON.stringify({ error: err.message }));
    });
    proxyReq.write(payload);
    proxyReq.end();
  } catch (e) {
    console.error('[cover-proxy] exception:', e.message);
    res.writeHead(400);
    res.end(JSON.stringify({ error: e.message }));
  }
}

// POST /abs-cover-proxy — fetch image server-side, upload to Audiobookshelf via multipart
async function handleABSCoverProxy(req, res) {
  try {
    const { itemId, imageUrl, absUrl, token } = JSON.parse(await readBody(req));
    console.log(`[abs-cover-proxy] itemId=${itemId} absUrl=${absUrl}`);

    if (!absUrl) throw new Error('Missing absUrl parameter');

    let imageBuffer;
    let contentType = 'image/jpeg';
    let extension = 'jpg';

    if (imageUrl.startsWith('data:')) {
      const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) throw new Error('Invalid data URL format');
      contentType = match[1] || 'image/jpeg';
      const ctLower = contentType.toLowerCase();
      if (ctLower.includes('webp')) extension = 'webp';
      else if (ctLower.includes('png')) extension = 'png';
      else if (ctLower.includes('gif')) extension = 'gif';
      else if (ctLower.includes('bmp')) extension = 'bmp';
      imageBuffer = Buffer.from(match[2], 'base64');
    } else {
      imageBuffer = await fetchImageBuffer(imageUrl);
      const urlLower = imageUrl.toLowerCase();
      if (urlLower.endsWith('.webp')) { contentType = 'image/webp'; extension = 'webp'; }
      else if (urlLower.endsWith('.png')) { contentType = 'image/png'; extension = 'png'; }
      else if (urlLower.endsWith('.gif')) { contentType = 'image/gif'; extension = 'gif'; }
      else if (urlLower.endsWith('.bmp')) { contentType = 'image/bmp'; extension = 'bmp'; }
    }

    const boundary = '----FolioFormBoundary' + Math.random().toString(36).substring(2);
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="cover"; filename="cover.${extension}"\r\nContent-Type: ${contentType}\r\n\r\n`),
      imageBuffer,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const absTarget = translateInternalUrl(new URL(absUrl.replace(/\/$/, '')));
    const options = {
      hostname: absTarget.hostname,
      port: Number(absTarget.port) || (absTarget.protocol === 'https:' ? 443 : 80),
      path: `/api/items/${itemId}/cover?token=${token}`,
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': payload.length,
      },
    };
    const transport = absTarget.protocol === 'https:' ? https : http;
    const proxyReq = transport.request(options, (proxyRes) => {
      let respBody = '';
      proxyRes.on('data', c => { respBody += c; });
      proxyRes.on('end', () => {
        console.log(`[abs-cover-proxy] ABS responded: ${proxyRes.statusCode} — ${respBody.substring(0, 200)}`);
        const ok = proxyRes.statusCode >= 200 && proxyRes.statusCode < 300;
        res.writeHead(ok ? 200 : proxyRes.statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: proxyRes.statusCode, ok, body: respBody }));
      });
    });
    proxyReq.on('error', (err) => {
      console.error('[abs-cover-proxy] request error:', err.message);
      res.writeHead(502);
      res.end(JSON.stringify({ error: err.message }));
    });
    proxyReq.write(payload);
    proxyReq.end();
  } catch (e) {
    console.error('[abs-cover-proxy] exception:', e.message);
    res.writeHead(400);
    res.end(JSON.stringify({ error: e.message }));
  }
}

// GET /openlibrary-proxy?url=... — fetch any openlibrary URL server-side, following redirects
function handleOpenLibraryProxy(req, res, targetUrl = null, redirectCount = 0) {
  if (!targetUrl) {
    const parsed = new URL(req.url, 'http://localhost');
    targetUrl = parsed.searchParams.get('url');
  }
  if (!targetUrl || !targetUrl.startsWith('https://')) {
    res.writeHead(400); res.end(JSON.stringify({ error: 'Missing or invalid url param' })); return;
  }
  if (redirectCount > 5) { res.writeHead(502); res.end(JSON.stringify({ error: 'Too many redirects' })); return; }
  https.get(targetUrl, { headers: { 'User-Agent': 'KavitaReader/1.0' } }, (upstream) => {
    if ((upstream.statusCode === 301 || upstream.statusCode === 302 || upstream.statusCode === 307 || upstream.statusCode === 308) && upstream.headers.location) {
      upstream.resume();
      handleOpenLibraryProxy(req, res, upstream.headers.location, redirectCount + 1);
      return;
    }
    const ct = upstream.headers['content-type'] || 'application/octet-stream';
    res.writeHead(upstream.statusCode, { 'Content-Type': ct, 'Access-Control-Allow-Origin': '*' });
    upstream.pipe(res);
  }).on('error', (err) => {
    console.error('[openlibrary-proxy] error:', err.message);
    if (!res.headersSent) { res.writeHead(502); res.end(JSON.stringify({ error: err.message })); }
  });
}

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url);

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    handleOptions(req, res);
    return;
  }

  // Handle proxy requests
  if (parsedUrl.pathname === '/proxy' || parsedUrl.pathname === '/dynamic-proxy') {
    handleProxy(req, res);
    return;
  }

  // Cover upload / fetch proxies (must precede static fallback)
  if (parsedUrl.pathname === '/cover-proxy' && req.method === 'POST') {
    handleCoverProxy(req, res);
    return;
  }
  if (parsedUrl.pathname === '/abs-cover-proxy' && req.method === 'POST') {
    handleABSCoverProxy(req, res);
    return;
  }
  if (parsedUrl.pathname === '/openlibrary-proxy') {
    handleOpenLibraryProxy(req, res);
    return;
  }

  // Serve static files
  const pathname = parsedUrl.pathname === '/' ? '/index.html' : parsedUrl.pathname;
  let filePath = path.join(STATIC_DIR, pathname === '/index.html' ? 'index.html' : pathname);
  if (pathname === '/index.html') {
    serveHtml(res, filePath);
    return;
  }
  serveStaticFile(res, filePath, pathname);
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Serving static files from ${STATIC_DIR}`);
});
