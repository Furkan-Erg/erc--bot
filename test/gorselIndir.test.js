const { test } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const http = require('node:http');
const { gorselIndir, boyutOku, guvenliCozumle } = require('../src/utils/gorselIndir');

test('yerel dosya ve iç ağ adresleri açılmaz', async () => {
  for (const adres of [
    '/app/data/bot.sqlite',
    'file:///etc/passwd',
    'http://127.0.0.1/a.png',
    'http://2130706433/a.png', // 127.0.0.1'in onluk yazımı
    'http://0x7f.1/a.png',
    'http://10.0.0.5/a.png',
    'http://172.17.0.1:8080/a.png',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/a.png',
    'http://[::ffff:127.0.0.1]/a.png',
  ]) {
    await assert.rejects(gorselIndir(adres), /izin yok|Yalnız http|Invalid URL/, adres);
  }
});

test('iç ağa çözülen alan adı ve iç ağa yönlendirme de engellenir', async (t) => {
  let istek = 0;
  const sunucu = http.createServer((_req, res) => { istek += 1; res.end(); }).listen(0, '127.0.0.1');
  await new Promise((r) => sunucu.once('listening', r));
  t.after(() => sunucu.close());

  await assert.rejects(gorselIndir(`http://localhost:${sunucu.address().port}/a.png`), /İç ağ adresine izin yok/);
  assert.equal(istek, 0);

  t.mock.method(dns, 'lookup', (_h, _o, bitti) => bitti(null, '93.184.215.14', 4));
  guvenliCozumle('ornek.com', {}, (err, ip) => { assert.equal(err, null); assert.equal(ip, '93.184.215.14'); });

  // Dış adres gibi davranan ilk cevap iç ağa yönlendiriyor.
  t.mock.method(http, 'get', (_url, _secenek, cevap) => {
    cevap({ statusCode: 302, headers: { location: 'http://10.0.0.5/' }, destroy() {} });
    return { on() {} };
  });
  await assert.rejects(gorselIndir('http://ornek.com/a.png'), /izin yok: 10\.0\.0\.5/);
});

test('görsel boyutu çözmeden önce başlıktan okunur', async (t) => {
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(30000, 16);
  png.writeUInt32BE(30000, 20);
  assert.deepEqual(boyutOku(png), [30000, 30000]);

  const gif = Buffer.alloc(24);
  gif.write('GIF89a');
  gif.writeUInt16LE(320, 6);
  gif.writeUInt16LE(200, 8);
  assert.deepEqual(boyutOku(gif), [320, 200]);

  // SOI, 4 baytlık APP0, ardından SOF0: yükseklik 480, genişlik 640.
  const jpeg = Buffer.concat([Buffer.from('ffd8ffe000040000ffc0001108' + '01e0' + '0280' + '03', 'hex'), Buffer.alloc(10)]);
  assert.deepEqual(boyutOku(jpeg), [640, 480]);
  assert.equal(boyutOku(Buffer.alloc(64)), null);

  t.mock.method(http, 'get', (_url, _secenek, cevap) => {
    cevap(Object.assign((async function* () { yield png; })(), { statusCode: 200, headers: {}, destroy() {} }));
    return { on() {} };
  });
  await assert.rejects(gorselIndir('http://ornek.com/buyuk.png'), /Görsel çok büyük/);
});
