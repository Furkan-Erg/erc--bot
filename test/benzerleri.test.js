// Benzerleri: seçimin açılan şarkının tarzında kalması ve Mix listesinin hesapsız istenmesi. yt-dlp taklittir.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const kaynak = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mix-testi-')), 'cerez.txt');
process.env.YTDLP_COOKIES = kaynak;
let cevap;
const istekler = [];
cp.execFile = (_yol, args, _secenek, bitti) => { // ytdlp.js yüklenmeden önce
  const cerezli = args.includes('--cookies');
  istekler.push(cerezli);
  setImmediate(() => bitti(...cevap(cerezli)));
  return {};
};
const ytdlp = require('../src/music/ytdlp');
const kalite = require('../src/music/kalite');

const sarki = (title, channel = 'x') => ({ title, channel, url: title, duration: 200 });
const adlar = (liste) => liste.map((s) => s.title);
const L = (metin) => metin.split(' ').map((ad) => sarki(ad));

test('iki listede de geçenler öne gelir, sonra açılan şarkının listesi, en son son çalanınki', () => {
  assert.deepEqual(adlar(kalite.ortaklariOneAl(L('a b c d'), L('rap d b'))), ['b', 'd', 'a', 'c', 'rap']);
  assert.deepEqual(adlar(kalite.ortaklariOneAl([], L('a b'))), ['a', 'b']);
  assert.deepEqual(adlar(kalite.ortaklariOneAl(L('a b'), [])), ['a', 'b']);
});

test('sanatçının kendi kanalı, başlıkta "Official" olmasa da resmîdir', () => {
  const thunder = sarki('Imagine Dragons - Thunder', 'ImagineDragons');
  assert.ok(kalite.resmiMi(thunder));
  assert.ok(kalite.resmiMi(sarki('Eminem - Not Afraid', 'EminemMusic')));
  assert.ok(!kalite.resmiMi(sarki('Arctic Monkeys - 505', 'Pizza Music')));
  assert.ok(!kalite.resmiMi(sarki('Numb', 'Numb')));
  assert.equal(kalite.enIyiniSec([thunder, sarki('Başka - Şarkı (Official Video)')]), thunder);
});

test('Mix önce hesapsız istenir; hata verir ya da boş gelirse çerezle yeniden istenir', async (t) => {
  t.after(() => fs.rmSync(path.dirname(kaynak), { recursive: true, force: true }));
  const satirlar = 'aaaaaaaaaaa\t200\tx\tA\nbbbbbbbbbbb\t200\tx\tB\n';
  const iste = async (yeni) => {
    cevap = yeni;
    istekler.length = 0;
    return adlar(await ytdlp.getMix('aaaaaaaaaaa'));
  };
  fs.writeFileSync(kaynak, '');
  assert.deepEqual(await iste(() => [null, satirlar, '']), ['A', 'B']);
  assert.deepEqual(istekler, [false]);
  assert.deepEqual(await iste((cerezli) => (cerezli ? [null, satirlar, ''] : [new Error('x'), '', 'Sign in'])), ['A', 'B']);
  assert.deepEqual(istekler, [false, true]);
  await iste((cerezli) => [null, cerezli ? satirlar : '', '']);
  assert.deepEqual(istekler, [false, true]);

  fs.rmSync(kaynak);
  await assert.rejects(iste(() => [new Error('x'), '', 'ERROR: olmadı']), /olmadı/);
  assert.deepEqual(istekler, [false]); // çerez yoksa ikinci istek boşuna
});
