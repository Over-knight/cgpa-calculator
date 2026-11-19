import { exec } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize } from '../shared/gpa.js';
import { ResultsFile, ValidationError, validateStore } from './store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 4321;
const URL_BASE = `http://localhost:${PORT}`;
const results = new ResultsFile(path.join(ROOT, 'data'));

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage, limit = 2_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new ValidationError('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  if (pathname === '/api/data') {
    if (req.method === 'GET') return sendJson(res, 200, await results.load());
    if (req.method === 'PUT') {
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        if (e instanceof ValidationError) throw e;
        throw new ValidationError('Body is not valid JSON');
      }
      const saved = await results.save(validateStore(body));
      return sendJson(res, 200, { ok: true, updatedAt: saved.updatedAt, summary: summarize(saved) });
    }
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  if (pathname === '/api/summary' && req.method === 'GET') {
    return sendJson(res, 200, summarize(await results.load()));
  }
  sendJson(res, 404, { error: 'Not found' });
}

async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.resolve(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { error: 'Forbidden' });
  try {
    if (!(await stat(file)).isFile()) throw new Error('not a file');
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', URL_BASE);
  try {
    if (pathname.startsWith('/api/')) await handleApi(req, res, pathname);
    else await serveStatic(res, pathname);
  } catch (e) {
    const status = e instanceof ValidationError ? 400 : 500;
    if (status === 500) console.error(e);
    sendJson(res, status, { error: e instanceof Error ? e.message : String(e) });
  }
});

function openBrowser(): void {
  if (process.argv.includes('--no-open')) return;
  const cmd =
    process.platform === 'win32' ? `start "" "${URL_BASE}"`
    : process.platform === 'darwin' ? `open "${URL_BASE}"`
    : `xdg-open "${URL_BASE}"`;
  exec(cmd);
}

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`\n  Port ${PORT} is busy — the tracker is probably already running. Opening ${URL_BASE}\n`);
    openBrowser();
    process.exit(0);
  }
  throw e;
});

server.listen(PORT, '127.0.0.1', async () => {
  try {
    const s = summarize(await results.load());
    console.log(`\n  CGPA Tracker running at ${URL_BASE}`);
    console.log(`  Results file: ${results.file}`);
    console.log(`  CGPA ${s.cgpa.toFixed(2)} · ${s.gradedUnits}/${s.targetUnits} units · ${s.degreeClass ?? 'no results yet'}`);
    console.log(`\n  Press Ctrl+C to stop.\n`);
  } catch (e) {
    console.error(`\n  Could not read results: ${e instanceof Error ? e.message : e}\n`);
  }
  openBrowser();
});
