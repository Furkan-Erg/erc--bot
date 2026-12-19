// Siteye giriş: üye Discord'da "Sitede aç"a basar, bot yalnız ona tek kullanımlık bir bağlantı gösterir. Kimin bastığını
// Discord söylediği için şifre ya da ayrı giriş gerekmez. Oturum imzalı bir çerezdir; sunucuda saklanmaz, bot yeniden başlayınca sürer.
const crypto = require('node:crypto');

const SESSION_SECONDS = 7 * 24 * 60 * 60;
const TICKET_MS = 5 * 60 * 1000;

function readCookie(req, name) {
  const pair = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return pair?.slice(name.length + 1) ?? '';
}

function sameText(a, b) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** `findMember(id)`: kullanıcı şu an sunucunun üyesiyse kullanıcı nesnesini, değilse boş değer döndürür. */
function createAuth({ secret, baseUrl, findMember, now = Date.now }) {
  const tickets = new Map(); // bilet -> { id, expires }
  const flags = `Path=/; HttpOnly; SameSite=Lax${baseUrl.startsWith('https:') ? '; Secure' : ''}`;
  const sign = (text) => crypto.createHmac('sha256', secret).update(`site-oturumu:${text}`).digest('base64url');
  const redirect = (res, location, cookie) =>
    res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...(cookie && { 'Set-Cookie': cookie }) }).end();

  function getUser(req) {
    const [id, expires, signature = ''] = readCookie(req, 'oturum').split('.');
    if (!sameText(signature, sign(`${id}.${expires}`)) || Number(expires) < now()) return null;
    return findMember(id) ?? null; // sunucudan ayrılanın çerezi de geçmez
  }

  function createLink(id) {
    if (!findMember(id)) return null;
    // Aynı kişinin önceki bağlantısı ve süresi dolanlar geçersiz olur.
    for (const [key, ticket] of tickets) if (ticket.id === id || ticket.expires < now()) tickets.delete(key);
    const key = crypto.randomBytes(24).toString('base64url');
    tickets.set(key, { id, expires: now() + TICKET_MS });
    return new URL(`/giris?bilet=${key}`, baseUrl).href;
  }

  function login(req, res, key) {
    const ticket = tickets.get(key);
    tickets.delete(key);
    if (ticket && ticket.expires >= now()) {
      const session = `${ticket.id}.${now() + SESSION_SECONDS * 1000}`;
      return redirect(res, '/', `oturum=${session}.${sign(session)}; Max-Age=${SESSION_SECONDS}; ${flags}`);
    }
    // Aynı bağlantıya ikinci kez basan zaten girmiş olabilir.
    return redirect(res, getUser(req) ? '/' : '/?eski');
  }

  // Yol girişle ilgiliyse yanıtı verir ve true döndürür.
  function handle(req, res, pathname, params) {
    if (pathname === '/giris') login(req, res, params.get('bilet'));
    else if (pathname === '/cikis') redirect(res, '/', `oturum=; Max-Age=0; ${flags}`);
    else return false;
    return true;
  }

  return { getUser, handle, createLink };
}

module.exports = { createAuth };
