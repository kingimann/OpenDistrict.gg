// A static file server for tests/perf: serves a folder as GitHub Pages does (gzip, Cache-Control max-age=600).
//   node tests/perf/serve.js <dir> <port>
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const [dir, port] = [process.argv[2], Number(process.argv[3] || 8099)];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dir, path.normalize(p));
  if (!f.startsWith(path.resolve(dir)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const body = fs.readFileSync(f), type = TYPES[path.extname(f)] || 'application/octet-stream';
  const gz = /gzip/.test(req.headers['accept-encoding'] || '') && !/png$/.test(f);
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'max-age=600', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  res.end(gz ? zlib.gzipSync(body) : body);
}).listen(port, '127.0.0.1');
