import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const root = resolve('public');
const types = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.svg':'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, `.${path}`);
    if (file !== root && !file.startsWith(root + sep)) return res.writeHead(403).end('Forbidden');
    const target = await stat(file).then(info => info.isDirectory() ? resolve(file, 'index.html') : file);
    res.writeHead(200, { 'Content-Type':types[extname(target)] || 'application/octet-stream', 'Cache-Control':'no-store' });
    res.end(await readFile(target));
  } catch { res.writeHead(404).end('Not found'); }
});
const port = Number(process.env.PREVIEW_PORT || 4173);
server.listen(port, '0.0.0.0', () => console.log(`Local presentation preview: http://localhost:${port}`));
