// Local preview of the product page: node site/serve.mjs [port]
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const root = import.meta.dirname;
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
const headers = Object.fromEntries(JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8')).headers[0].headers
  .map(({ key, value }) => [key, value]));
const port = Number(process.argv[2]) || 4173;

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://x').pathname;
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  const type = types[extname(file)];
  try {
    if (!type || !file.startsWith(root + sep)) throw new Error('outside');
    const body = await readFile(file);
    response.writeHead(200, { ...headers, 'Content-Type': type }).end(body);
  } catch {
    response.writeHead(404).end('Não encontrado');
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port));
