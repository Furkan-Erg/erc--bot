// Arka plan videolarını üretir: görünmez tarayıcı her kareyi çizer, ffmpeg videoya çevirir. Siteye yalnız çıktılar gider.
//   npm i three --prefix KLASÖR
//   THREE_DIR=KLASÖR/node_modules/three node src/web/scene-maker/render.mjs cuzdan komutlar    → public/scenes/*.mp4, *.jpg
//   THREE_DIR=... node src/web/scene-maker/render.mjs --still 0.4 KLASÖR cuzdan                → yalnız deneme karesi
// ffmpeg ve Edge/Chrome gerekir; tarayıcının yolu farklıysa BROWSER ile verilir.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const FPS = 30;
const here = fileURLToPath(new URL('.', import.meta.url));
const three = process.env.THREE_DIR;
if (!three) throw new Error('THREE_DIR verilmedi');
const browser = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const names = process.argv.slice(2);
const [, still, stillDir] = names[0] === '--still' ? names.splice(0, 3) : [];

const PAGE = `<!DOCTYPE html><meta charset="utf-8">
<script type="importmap">{ "imports": { "three": "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } }</script>
<script type="module" src="/scenes.mjs"></script>`;

function startEncoder(name) {
  const file = join(here, '../public/scenes', name);
  return spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-maxrate', '3500k', '-bufsize', '7000k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${file}.mp4`,
    '-frames:v', '1', '-q:v', '4', `${file}.jpg`], { stdio: ['pipe', 'inherit', 'inherit'] });
}

function serveFile(pathname, res) {
  if (pathname === '/') return res.setHeader('Content-Type', 'text/html').end(PAGE);
  const file = pathname.startsWith('/three/') ? join(three, normalize(pathname.slice(6))) : join(here, pathname === '/parts.mjs' ? 'parts.mjs' : 'scenes.mjs');
  try {
    const content = readFileSync(file);
    return res.setHeader('Content-Type', 'text/javascript').end(content);
  } catch {
    return res.writeHead(404).end();
  }
}

function renderScene(name) {
  return new Promise((resolve, reject) => {
    let edge;
    let encoder;
    const server = createServer(async (req, res) => {
      const { pathname } = new URL(req.url, 'http://x');
      if (req.method !== 'POST') return serveFile(pathname, res);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      if (pathname === '/log') console.log(name, body.toString());
      if (pathname === '/frame' && still) writeFileSync(join(stillDir, `${name}.jpg`), body);
      else if (pathname === '/frame') {
        encoder ??= startEncoder(name);
        if (!encoder.stdin.write(body)) await new Promise((r) => encoder.stdin.once('drain', r));
      }
      res.end();
      if (pathname !== '/done' && pathname !== '/fail') return;
      edge.kill();
      server.close();
      if (pathname === '/fail') return reject(new Error(body.toString()));
      if (!encoder) return resolve();
      encoder.on('close', (code) => (code ? reject(new Error(`ffmpeg ${code}`)) : resolve()));
      encoder.stdin.end();
    });
    server.listen(0, '127.0.0.1', () => {
      const query = new URLSearchParams({ scene: name, fps: FPS, ...(still && { still }) });
      edge = spawn(browser, ['--headless=new', '--no-first-run', '--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist',
        `--user-data-dir=${mkdtempSync(join(tmpdir(), 'sahne-'))}`, `http://127.0.0.1:${server.address().port}/?${query}`], { stdio: 'ignore' });
    });
  });
}

for (const name of names) {
  const start = Date.now();
  await renderScene(name);
  console.log(`${name}: ${Math.round((Date.now() - start) / 1000)} sn`);
}
process.exit(); // kapanan tarayıcının açık bağlantıları beklenmesin
