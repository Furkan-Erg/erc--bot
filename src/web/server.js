const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const logger = require('../utils/logger');

const PUBLIC_DIR = path.join(__dirname, 'public');
const load = (name, type) => ({ type: type.startsWith('text/') ? `${type}; charset=utf-8` : type, body: fs.readFileSync(path.join(PUBLIC_DIR, name)) });
const MEDIA = { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };
const loadFolder = (folder) => Object.fromEntries(fs.readdirSync(path.join(PUBLIC_DIR, folder))
  .filter((name) => MEDIA[path.extname(name)])
  .map((name) => [`/${folder}/${name}`, { ...load(`${folder}/${name}`, MEDIA[path.extname(name)]), media: true }]));
// Yalnız bu dosyalar sunulur; istekteki yol dosya sistemine hiç ulaşmaz.
const FILES = {
  '/': load('index.html', 'text/html'),
  '/app.js': load('app.js', 'text/javascript'),
  '/pages.js': load('pages.js', 'text/javascript'),
  '/style.css': load('style.css', 'text/css'),
  '/search.js': load('search.js', 'text/javascript'),
  '/clip.js': load('clip.js', 'text/javascript'),
  '/art.js': load('art.js', 'text/javascript'),
  '/commands.js': load('commands.js', 'text/javascript'),
  '/scene.js': load('scene.js', 'text/javascript'),
  // Arka planlar (scene-maker/ üretir) ve komut görselleri. Değiştirmek için dosyayı değiştirmek yeter.
  ...loadFolder('scenes'),
  ...loadFolder('emoji'),
};
const LOGIN = fs.readFileSync(path.join(PUBLIC_DIR, 'login.html'), 'utf8');
const EXPIRED_NOTE = "Bu bağlantının süresi dolmuş ya da daha önce kullanılmış. Discord'dan yenisini al.";
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self' https://www.youtube.com; style-src 'self'; connect-src 'self'; " +
    "img-src 'self' https://i.ytimg.com; media-src 'self'; frame-src https://www.youtube.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  // YouTube oynatıcısı sayfanın adresini göremezse videoyu açmıyor (hata 153); bu yüzden no-referrer olamaz.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
};
const MAX_BODY = 1024;
const MAX_QUERY = 100;
// Değişiklik olmasa da konum gönderilir ki sayfalardaki küçük kaymalar düzelsin.
const HEARTBEAT_MS = 5000;

const ACTIONS = {
  seek: (player, value) => player.seek(value),
  togglePause: (player) => player.togglePause(),
  skip: (player, value, user) => player.skip(value, user),
  shuffle: (player) => player.shuffle(),
  cycleLoop: (player) => player.cycleLoop(),
};

// Saklanır ki sahne değiştikçe yeniden inmesin. Safari videoyu yalnız parça parça (Range) ister.
function sendMedia(req, res, { type, body }) {
  const headers = { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600', 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (!range) return res.writeHead(200, headers).end(body);
  const start = Number(range[1]);
  const end = Math.min(range[2] ? Number(range[2]) : Infinity, body.length - 1);
  if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${body.length}` }).end();
  return res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${body.length}` }).end(body.subarray(start, end + 1));
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    // Fazlası atılır ama okunur: yarıda kesilirse bağlantı kopar ve tarayıcı yanıtı göremez.
    if (body.length <= MAX_BODY) body += chunk;
  }
  if (body.length > MAX_BODY) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/**
 * Sitenin sunucusu. `player` oynatıcıyı temsil eder: `getState()`, `onChange(fn)` ve ACTIONS'taki işlemler,
 * bir de `add(track)`: şarkı hemen başladıysa true, sıraya girdiyse false döner.
 * `search` YouTube aramasıdır (search.js). `site` geri kalan her şeydir (site.js), `getUser(req)` isteği yapan üyeyi verir.
 * `player.denied(user, adding)` varsa işlemi yasaklayan nedeni döndürür. `auth` giriş yollarını karşılar (auth.js);
 * denemede ikisi de yoktur. `getUser` boş dönerse kişi girmemiştir: sayfa yerine giriş ekranını görür, API 401 verir.
 */
function createWebServer({ player, site, getUser, search, auth, prefix = '!' }) {
  const clients = new Set();
  const message = () => `data: ${JSON.stringify(player.getState())}\n\n`;
  const broadcast = () => {
    if (clients.size === 0) return;
    const data = message();
    for (const res of clients) res.write(data);
  };

  const sendJson = (res, data) =>
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));

  // Mesajlar Discord biçimiyle yazılıdır; site düz metin gösterir.
  const refuse = (res, reason) => {
    res.writeHead(403, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: reason.replace(/\*\*|`/g, '') }));
  };

  async function control(user, body, res) {
    const action = Object.hasOwn(ACTIONS, body?.action ?? '') && ACTIONS[body.action];
    if (!action || (body.action === 'seek' && !(Number.isFinite(body.value) && body.value >= 0))) {
      return res.writeHead(400).end();
    }
    const reason = player.denied?.(user, false);
    if (reason) return refuse(res, reason);
    const ok = await action(player, body.value, user);
    return res.writeHead(ok === false ? 409 : 204).end();
  }

  function play(user, body, res) {
    const track = search.getTrack(body?.videoId);
    if (!track) return res.writeHead(404).end();
    const reason = player.denied?.(user, true);
    if (reason) return refuse(res, reason);
    const { videoId, title, duration } = track;
    return sendJson(res, { started: player.add({ videoId, title, duration, requestedBy: user.username }, user) });
  }

  async function find(res, kind, query) {
    const text = (query ?? '').trim();
    if (!text || text.length > MAX_QUERY) return res.writeHead(400).end();
    try {
      return sendJson(res, await search[kind](text));
    } catch (err) {
      logger.warn(`Site araması başarısız: ${err.message}`);
      return res.writeHead(502).end();
    }
  }

  async function post(user, req, res, pathname) {
    // JSON şartı, başka bir sitenin ziyaretçi adına form göndermesini engeller.
    if (!req.headers['content-type']?.startsWith('application/json')) return res.writeHead(415).end();
    const body = await readJson(req);
    if (pathname === '/api/control') return control(user, body, res);
    if (pathname === '/api/play') return play(user, body, res);
    if (pathname !== '/api/command') return res.writeHead(404).end();
    const result = await site.run(user, body?.name, body?.options);
    return result ? sendJson(res, result) : res.writeHead(400).end();
  }

  const server = http.createServer(async (req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      if (req.method !== 'GET' && req.method !== 'POST') return res.writeHead(405).end();
      if (req.method === 'GET' && (auth?.handle(req, res, pathname, searchParams))) return undefined;
      const user = getUser(req);
      if (!user && pathname.startsWith('/api/')) return res.writeHead(401).end();
      if (!user && pathname === '/') {
        const note = searchParams.has('eski') ? EXPIRED_NOTE : '';
        return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(LOGIN.replace('<!--not-->', note).replace('<!--onek-->', () => prefix));
      }
      if (req.method === 'POST') return await post(user, req, res, pathname);

      if (pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' }); // nginx olayları biriktirmesin
        res.write(`retry: 2000\n${message()}`);
        clients.add(res);
        res.on('close', () => clients.delete(res));
        res.on('error', () => {}); // kopan sayfaya yazmak botu düşürmesin
        return undefined;
      }

      if (pathname === '/api/suggest') return await find(res, 'suggest', searchParams.get('q'));
      if (pathname === '/api/search') return await find(res, 'search', searchParams.get('q'));
      if (pathname === '/api/site') return sendJson(res, site.overview(user));

      const file = Object.hasOwn(FILES, pathname) && FILES[pathname];
      if (!file) return res.writeHead(404).end();
      if (file.media) return sendMedia(req, res, file);
      return res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': 'no-cache' }).end(file.body);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      return res.end();
    }
  });

  player.onChange(broadcast);
  const heartbeat = setInterval(broadcast, HEARTBEAT_MS);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));
  return server;
}

module.exports = { createWebServer };
