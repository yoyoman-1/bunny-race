// Minimal static server for local play and headless tests.
//
// Replaces `python -m http.server`, which kept timing out under Chrome's
// parallel module/asset fetches (HTTP/1.0, no keep-alive) - the real cause of
// the intermittent "game never booted" failures. Node's http server speaks
// HTTP/1.1 with keep-alive and handles the concurrent loads fine.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { join, normalize, resolve, extname } from 'node:path';

// resolve() so the separator style matches join()'s output on Windows -
// comparing 'C:/x' against 'C:\\x\\y' silently 403s everything otherwise.
const ROOT = resolve(process.argv[3] || new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const PORT = Number(process.argv[2] || 8777);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
};

createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  // Contain the path inside ROOT: normalize first, then reject any attempt to
  // climb out with .. segments.
  const rel = normalize(urlPath).replace(/^[/\\]+/, '');
  const file = join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
  let st;
  try { st = statSync(file); } catch { res.writeHead(404).end('not found'); return; }
  if (st.isDirectory()) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, {
    'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': 'no-cache',
  });
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`serving ${ROOT} at http://127.0.0.1:${PORT}/src/index.html`);
});
