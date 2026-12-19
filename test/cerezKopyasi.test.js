// yt-dlp'ye verilen çerez kopyası: kaynak salt okunur olsa da yazılabilir, ortak /tmp'nin dışında ve geçici olmalı.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const klasor = fs.mkdtempSync(path.join(os.tmpdir(), 'cerez-testi-'));
const kaynak = path.join(klasor, 'kaynak.txt');
process.env.YTDLP_COOKIES = kaynak;
const { baseArgs } = require('../src/music/ytdlp');
after(() => {
  fs.chmodSync(kaynak, 0o600);
  fs.rmSync(klasor, { recursive: true, force: true });
});
const cerezYolu = ({ args }) => (args.includes('--cookies') ? args[args.indexOf('--cookies') + 1] : null);

test('çerez kopyası yazılabilir, kendi klasöründe, her süreçte ayrı ve iş bitince silinir', async () => {
  assert.equal(cerezYolu(baseArgs()), null); // dosya yokken çerez verilmez

  fs.writeFileSync(kaynak, 'deneme');
  fs.chmodSync(kaynak, 0o444);
  const istekler = [baseArgs(), baseArgs()];
  const [bir, iki] = istekler.map(cerezYolu);
  assert.notEqual(bir, iki);
  assert.notEqual(path.dirname(bir), os.tmpdir());
  assert.equal(fs.readFileSync(bir, 'utf8'), 'deneme');
  fs.writeFileSync(bir, 'yt-dlp geri yazdı');
  assert.equal(fs.readFileSync(kaynak, 'utf8'), 'deneme');

  istekler.forEach((i) => i.temizle());
  for (let n = 0; n < 50 && [bir, iki].some((y) => fs.existsSync(path.dirname(y))); n++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(![bir, iki].some((y) => fs.existsSync(path.dirname(y))));
});
