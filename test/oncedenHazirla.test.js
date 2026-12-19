// Sıradaki şarkının, çalan başlar başlamaz belleğe indirilmesi. yt-dlp ve Discord taklit, ses küçük bir WebM/Opus.
process.env.DISCORD_TOKEN ||= 'test';
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough, Readable } = require('node:stream');
const { createAudioResource } = require('@discordjs/voice');
const ytdlp = require('../src/music/ytdlp');
const musicManager = require('../src/music/musicManager');

// En küçük WebM/Opus dosyası: 100 sessiz paket (2 sn). Her öge: kimlik, 4 baytlık uzunluk, içerik.
const oge = (kimlik, ...icerik) => {
  const govde = Buffer.concat(icerik.map((i) => Buffer.from(i)));
  const uzunluk = Buffer.alloc(4);
  uzunluk.writeUInt32BE(0x10000000 + govde.length);
  return Buffer.concat([Buffer.from(kimlik, 'hex'), uzunluk, govde]);
};
const OPUS_HEAD = Buffer.concat([Buffer.from('OpusHead'), Buffer.from([1, 2, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0])]); // 2 kanal, 48 kHz
const SES = Buffer.concat([
  oge('1a45dfa3', oge('4282', 'webm')),
  oge('18538067',
    oge('1654ae6b', oge('ae', oge('d7', [1]), oge('83', [2]), oge('86', 'A_OPUS'), oge('63a2', OPUS_HEAD))),
    oge('1f43b675', oge('e7', [0]), ...Array.from({ length: 100 }, () => oge('a3', [0x81, 0, 0, 0x80, 0xf8, 0xff, 0xfe])))),
]);
createAudioResource(Readable.from([])); // ilk çağrı ffmpeg'i arayıp ~1 sn sürer, beklemeleri şaşırtmasın
const bekle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const url = (ad) => `https://youtu.be/${ad.repeat(11)}`;
const sarki = (ad, duration = 100) => ({ title: ad, url: url(ad), duration });
const durum = () => musicManager.getState('g');
const baglan = async () => {
  await bekle(20);
  durum().connection.emit('ready'); // gerçek bağlantı kurulmuyor; her şarkı başında beklenen "hazır" olayı
  await bekle();
};
const bitir = async () => {
  durum().player.stop(true); // şarkının kendiliğinden bitmesi
  await baglan();
};
afterEach(() => musicManager.stop('g'));

/** Sırayı başlatır. `davranis[ad]`: 'bekle' (ses `ver()` denince gelir) ya da 'hata'. Dönen: yt-dlp istekleri ve kanala yazılanlar. */
async function baslat(t, adlar, davranis = {}) {
  const istekler = [];
  const yazilar = [];
  t.mock.method(ytdlp, 'createStream', (adres, onError, istemci, arkaPlan) => {
    if (istemci === ytdlp.HIZLI_ISTEMCI) return { stream: Readable.from([], { objectMode: false }), kill() {}, stderrSon: () => 'hızlı yol yok', kapandi: Promise.resolve() }; // bkz. hizliAcilis.test.js
    const ad = adres.at(-1);
    const stream = new PassThrough();
    const istek = { ad, arkaPlan: Boolean(arkaPlan), olduruldu: false, ver() { stream.bytesRead = SES.length; stream.write(SES); setTimeout(() => stream.end(), 30); } };
    istekler.push(istek);
    if (davranis[ad] === 'hata' && arkaPlan) {
      onError(new Error("Sign in to confirm you're not a bot."));
      stream.end();
    } else if (davranis[ad] !== 'bekle') istek.ver();
    return { stream, kill() { istek.olduruldu = true; stream.end(); }, stderrSon: () => '', kapandi: Promise.resolve() };
  });
  const textChannel = { async send(icerik) { if (typeof icerik === 'string') yazilar.push(icerik); return { async edit() {}, async delete() {} }; } };
  const kanal = { id: 'k', name: 'k', members: { filter: () => ({ size: 1 }) }, permissionsFor: () => null };
  const guild = { id: 'g', name: 'g', members: { me: { voice: { channel: kanal } } }, voiceAdapterCreator: () => ({ sendPayload: () => true, destroy() {} }) };
  kanal.guild = guild;
  const ekle = (...yeni) => musicManager.enqueueMany(guild, kanal, textChannel, yeni);
  ekle(...adlar.map((a) => (typeof a === 'string' ? sarki(a) : a)));
  await baglan();
  const ozet = () => istekler.map((i) => i.ad + (i.arkaPlan ? '*' : '')).join(' '); // * = önceden hazırlama
  return { istekler, yazilar, ekle, ozet };
}

test('sıradaki şarkı önceden iner, geçişte yeniden istenmez, sonra onun sıradakisi hazırlanır', async (t) => {
  const { ozet } = await baslat(t, ['a', 'b', 'c']);
  assert.equal(ozet(), 'a b*');
  await bitir();
  assert.equal(durum().current.title, 'b');
  assert.equal(durum().onbellek.url, url('b'));
  assert.ok(durum().onbellek.paketler.length > 50);
  assert.equal(ozet(), 'a b* c*');
});

test('sıradaki değişince eski hazırlık bırakılır, yenisi yapılır', async (t) => {
  const { istekler, ozet } = await baslat(t, ['a', 'b', 'c']);
  musicManager.setLoop('g', 'sarki'); // aynı şarkı tekrarlanacak: hazırlık gereksiz
  await bekle();
  assert.ok(istekler[1].olduruldu);
  assert.equal(durum().hazir, null);
  musicManager.setLoop('g', 'kapali');
  await bekle();
  assert.equal(ozet(), 'a b* b*');
  musicManager.siradanGec('g', 1, 'ccccccccccc'); // panelden daha sonraki şarkı seçildi
  await bitir();
  assert.equal(durum().current.title, 'c');
  assert.ok(istekler[2].olduruldu);
  assert.equal(ozet(), 'a b* b* c');
});

test('hazırlık sürerken atlanırsa baştan başlanmaz; beklerken bir daha atlanırsa kesilir', async (t) => {
  const { istekler, ozet } = await baslat(t, ['a', 'b', 'c', 'd'], { b: 'bekle', c: 'bekle' });
  musicManager.skip('g');
  await bitir();
  assert.equal(durum().current.title, 'b');
  istekler[1].ver();
  await bekle();
  assert.equal(durum().onbellek.url, url('b'));
  assert.equal(ozet(), 'a b* c*');

  musicManager.skip('g');
  await bitir();
  assert.equal(durum().current.title, 'c'); // henüz ses yok
  musicManager.skip('g');
  await baglan();
  assert.ok(istekler[2].olduruldu);
  assert.equal(durum().current.title, 'd');
  assert.equal(ozet(), 'a b* c* d');
});

test('hazırlık başarısızsa kanala yazılmaz, şarkı sırası gelince normal yoldan açılır', async (t) => {
  const { yazilar, ozet } = await baslat(t, ['a', 'b'], { b: 'hata' });
  musicManager.refreshPanel('g');
  await bekle();
  assert.equal(ozet(), 'a b*'); // her panel tazelemede yeniden istenmez
  await bitir();
  assert.equal(ozet(), 'a b* b');
  assert.equal(durum().onbellek.url, url('b'));
  assert.deepEqual(yazilar, []);
});

test('durdurunca hazırlık silinir, çok uzun şarkı hazırlanmaz', async (t) => {
  const { istekler } = await baslat(t, ['a', 'b'], { b: 'bekle' });
  const { hazir } = durum();
  musicManager.stop('g');
  assert.ok(istekler[1].olduruldu);
  assert.equal(await hazir.onbellek, null);

  t.mock.restoreAll();
  const { ozet } = await baslat(t, ['a', sarki('b', 3 * 3600)]);
  assert.equal(ozet(), 'a');
});

test('Benzerleri: sıra boşken seçilecek şarkı hazırlanır, araya şarkı eklenirse o hazırlanır', async (t) => {
  t.mock.method(ytdlp, 'getMix', async (id) => [sarki(id[0]), sarki('x'), sarki('y')]);
  const { istekler, ekle, ozet } = await baslat(t, ['a']);
  assert.equal(ozet(), 'a');
  musicManager.toggleAutoplay('g');
  await bekle();
  assert.equal(ozet(), 'a x*');
  await bitir();
  assert.equal(durum().current.title, 'x');
  assert.equal(ozet(), 'a x* y*');
  ekle(sarki('b'));
  await bekle();
  assert.ok(istekler[2].olduruldu);
  assert.equal(ozet(), 'a x* y* b*');
});

test('Benzerleri: tarz, son çalana değil kullanıcının açtığı şarkıya bağlı kalır', async (t) => {
  const mixler = { a: 'abcd', b: 'bzyc', c: 'cwvd', e: 'ef' };
  t.mock.method(ytdlp, 'getMix', async (id) => [...mixler[id[0]]].map((ad) => sarki(ad)));
  const { ekle } = await baslat(t, ['a']);
  musicManager.toggleAutoplay('g');
  await bekle();
  const calan = [];
  for (let i = 0; i < 2; i++) {
    await bitir();
    calan.push(durum().current.title);
  }
  assert.deepEqual(calan, ['b', 'c']); // b'den sonra onun listesindeki z/y değil, ikisinde de geçen c
  ekle(sarki('e')); // kullanıcı yeni bir şarkı açınca tarz ona geçer
  await bitir();
  await bitir();
  assert.equal(durum().current.title, 'f');
});
