import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sheetsHandler from './api/sheets.js';
import writeHandler from './api/write.js';
import parseEditalHandler from './api/parse-edital.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.gs': 'text/plain; charset=utf-8'
};

function wrapResponse(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (obj) => {
    if (!res.getHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

async function readBodyBuffer(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname;

  if (pathname === '/api/sheets' || pathname === '/api/write' || pathname === '/api/parse-edital') {
    req.query = Object.fromEntries(url.searchParams.entries());
    if (req.method === 'POST' || req.method === 'PUT') {
      const buf = await readBodyBuffer(req);
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      req.body = ct.includes('application/pdf') ? buf : buf.toString('utf-8');
    }
    wrapResponse(res);
    try {
      if (pathname === '/api/sheets') {
        await sheetsHandler(req, res);
      } else if (pathname === '/api/write') {
        await writeHandler(req, res);
      } else {
        await parseEditalHandler(req, res);
      }
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
    return;
  }

  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(__dirname, relPath);
  if (!resolved.startsWith(__dirname)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    const target = stat.isDirectory() ? path.join(resolved, 'index.html') : resolved;
    const ext = path.extname(target).toLowerCase();
    const content = await fs.readFile(target);
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.end(content);
  } catch {
    res.statusCode = 404;
    res.end('Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`Painel de Estudo — TRT RS rodando em http://localhost:${PORT}`);
});
