import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = new URL('./', import.meta.url);
const allowed = new Set(['index.html', 'src/app.mjs', 'src/core.mjs', 'src/demo.mjs', 'src/dual.mjs', 'src/firmware.mjs', 'src/pins.mjs', 'src/assembler.mjs', 'src/worker.mjs', 'src/style.css']);
const mime = { html: 'text/html; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (!allowed.has(path)) { res.writeHead(404); res.end('Not found'); return; }
  try {
    const content = await readFile(fileURLToPath(new URL(path, root)));
    res.writeHead(200, {'Content-Type': mime[path.split('.').at(-1)], 'Cache-Control': 'no-store'}); res.end(content);
  } catch { res.writeHead(500); res.end('Could not read file'); }
}).listen(Number(process.env.PORT || 4173), '127.0.0.1', () => console.log(`TWIN-80: http://127.0.0.1:${process.env.PORT || 4173}`));
