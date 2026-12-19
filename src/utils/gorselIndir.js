// Kullanıcının verdiği adresten görsel indirir. canvas'ın loadImage'ı adresi denetlemeden açıyor: yerel dosya yolu ve
// sunucunun iç ağı (Docker ağı, bulut metadata adresi) da kabul ediliyor, süre ve boyut sınırı yok.
const dns = require('node:dns');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const ZAMAN_ASIMI_MS = 10_000;
const EN_FAZLA_BAYT = 15 * 1024 * 1024;
const EN_FAZLA_YONLENDIRME = 3;
// Küçük bir dosya açılınca gigabaytlarca bellek tutabilir; bu yüzden boyuta görsel çözülmeden önce başlıktan bakılır.
const EN_FAZLA_PIKSEL = 4096 * 4096;

const YASAK_AGLAR = new net.BlockList();
for (const [ag, onek] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]) {
  YASAK_AGLAR.addSubnet(ag, onek, 'ipv4');
}

// Denetim bağlantının kullandığı çözümlemenin içinde: ayrı bir ön denetimde DNS cevabı arada değiştirilebilirdi.
function guvenliCozumle(host, _secenekler, bitti) {
  dns.lookup(host, { family: 4 }, (err, ip) => {
    if (err) return bitti(err);
    if (YASAK_AGLAR.check(ip)) return bitti(new Error(`İç ağ adresine izin yok: ${host}`));
    bitti(null, ip, 4);
  });
}

function adresiDenetle(url) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Yalnız http/https adresi açılır');
  // Adres doğrudan IP ise çözümleme hiç çağrılmaz, burada bakılır. IPv6 (köşeli parantezli) desteklenmez.
  if (url.hostname.startsWith('[') || (net.isIP(url.hostname) && YASAK_AGLAR.check(url.hostname))) {
    throw new Error(`Bu adrese izin yok: ${url.hostname}`);
  }
}

async function indir(adres, kalanYonlendirme, signal) {
  const url = new URL(adres);
  adresiDenetle(url);

  const res = await new Promise((coz, reddet) => {
    const istemci = url.protocol === 'https:' ? https : http;
    istemci
      .get(url, { lookup: guvenliCozumle, family: 4, signal, headers: { 'User-Agent': 'Mozilla/5.0' } }, coz)
      .on('error', reddet);
  });

  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
    res.destroy();
    if (kalanYonlendirme === 0) throw new Error('Çok fazla yönlendirme');
    return indir(new URL(res.headers.location, url), kalanYonlendirme - 1, signal);
  }
  if (res.statusCode !== 200) {
    res.destroy();
    throw new Error(`HTTP ${res.statusCode}`);
  }

  const parcalar = [];
  let bayt = 0;
  for await (const parca of res) {
    bayt += parca.length;
    if (bayt > EN_FAZLA_BAYT) throw new Error('Dosya çok büyük'); // döngüden çıkış bağlantıyı da kapatır
    parcalar.push(parca);
  }
  return Buffer.concat(parcalar);
}

// PNG, GIF ve JPEG başlığından [genişlik, yükseklik] okur; başka bir biçimse null döner.
function boyutOku(b) {
  if (b.length < 24) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString('latin1', 0, 4) === 'GIF8') return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.readUInt16BE(0) !== 0xffd8) return null;

  // JPEG: boyut SOF bölümünde (C0-CF; C4, C8 ve CC başka bölümler).
  for (let i = 2; i + 9 <= b.length; ) {
    const tur = b[i + 1];
    if (b[i] !== 0xff || tur === 0xff) i += 1;
    else if (tur >= 0xc0 && tur <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(tur)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    else if (tur === 0x00 || tur === 0x01 || (tur >= 0xd0 && tur <= 0xd8)) i += 2; // uzunluk alanı olmayan işaretler
    else i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

async function gorselIndir(adres) {
  const buffer = await indir(adres, EN_FAZLA_YONLENDIRME, AbortSignal.timeout(ZAMAN_ASIMI_MS));
  const boyut = boyutOku(buffer);
  if (!boyut) throw new Error('Desteklenmeyen görsel biçimi');
  if (boyut[0] * boyut[1] > EN_FAZLA_PIKSEL) throw new Error('Görsel çok büyük');
  return buffer;
}

module.exports = { gorselIndir, boyutOku, guvenliCozumle };
