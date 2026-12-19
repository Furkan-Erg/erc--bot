// YouTube bot doğrulaması isteyince şarkının başka oynatıcılarla yeniden denenmesi. yt-dlp ve Discord taklittir.
process.env.DISCORD_TOKEN ||= 'test';
process.env.YENIDEN_DENEME_ARASI_MS = '20';
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const ytdlp = require('../src/music/ytdlp');
const musicManager = require('../src/music/musicManager');

const DOGRULAMA = "ERROR: [youtube] x: Sign in to confirm you're not a bot.";
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
afterEach(() => musicManager.stop('g'));

/** `sonuclar`: her denemenin hata metni ya da ses geldiyse null. Dönen: denenen oynatıcılar ve kanaldaki mesajlar. */
async function cal(t, sonuclar, atla = false) {
  const denenen = [];
  const mesajlar = [];
  t.mock.method(ytdlp, 'createStream', (_url, onError, istemci) => {
    if (istemci === ytdlp.HIZLI_ISTEMCI) return { stream: Readable.from([], { objectMode: false }), kill() {}, stderrSon: () => 'hızlı yol yok', kapandi: Promise.resolve() }; // bkz. hizliAcilis.test.js
    const hata = sonuclar[denenen.push(istemci) - 1];
    if (atla) musicManager.skip('g');
    if (hata) onError(new Error(hata));
    const stream = Readable.from(hata ? [] : [Buffer.alloc(8000)], { objectMode: false });
    stream.bytesRead = hata ? 0 : 8000;
    return { stream, kill() {}, stderrSon: () => hata ?? '', kapandi: Promise.resolve() };
  });
  const textChannel = {
    async send(icerik) {
      const mesaj = { icerik, gecmis: [icerik], silindi: false, async edit(yeni) { mesaj.icerik = yeni; mesaj.gecmis.push(yeni); return mesaj; }, async delete() { mesaj.silindi = true; } };
      mesajlar.push(mesaj);
      return mesaj;
    },
  };
  const kanal = { id: 'k', name: 'k', members: { filter: () => ({ size: 1 }) }, permissionsFor: () => null };
  const guild = { id: 'g', name: 'g', members: { me: { voice: { channel: kanal } } }, voiceAdapterCreator: () => ({ sendPayload: () => true, destroy() {} }) };
  kanal.guild = guild;
  musicManager.enqueueMany(guild, kanal, textChannel, [{ title: 'Sailor Song', url: 'https://youtu.be/aaaaaaaaaaa', duration: 100 }]);
  musicManager.getState('g').connection.emit('ready');
  await bekle(300);
  return { denenen, mesajlar, yazilar: mesajlar.filter((m) => typeof m.icerik === 'string') };
}

test('doğrulama: yeniden deneme normal istekle başlar, ses gelince durur, deneme mesajı tektir ve silinir', async (t) => {
  assert.deepEqual((await cal(t, [DOGRULAMA, null])).denenen, [null, null]);
  musicManager.stop('g');

  const { denenen, yazilar } = await cal(t, [DOGRULAMA, DOGRULAMA, 'HTTP Error 403: Forbidden', null]);
  assert.deepEqual(denenen, [null, null, 'ios_downgraded', null]);
  const deneme = yazilar.filter((m) => m.icerik.startsWith('⏳'));
  assert.equal(deneme.length, 1);
  assert.match(deneme[0].icerik, /2\/3/);
  assert.ok(deneme[0].silindi);
});

test('doğrulama: en fazla 3 kez yeniden denenir, sonunda asıl sebep yazılır', async (t) => {
  const { denenen, yazilar } = await cal(t, [DOGRULAMA, DOGRULAMA, 'Requested format is not available', ...Array(4).fill(DOGRULAMA), null]);
  assert.deepEqual(denenen, [null, null, 'ios_downgraded', null, 'tv_simply', null, 'mweb']);
  assert.deepEqual(yazilar[0].gecmis.map((y) => y.match(/\d\/3/)[0]), ['1/3', '2/3', '3/3']); // kanalda canlı izlenir
  assert.match(yazilar.at(-1).icerik, /Sailor Song.*doğrulaması istedi.*3 kez yeniden denedim/);
});

test('kaldırılmış video yeniden denenmez, takılan bir kez denenir, atlanan bırakılır', async (t) => {
  assert.deepEqual((await cal(t, ['Video unavailable'])).denenen, [null]);
  musicManager.stop('g');
  assert.deepEqual((await cal(t, ['HTTP Error 500', 'HTTP Error 500'])).denenen, [null, null]);
  musicManager.stop('g');
  assert.deepEqual((await cal(t, [DOGRULAMA], true)).denenen, [null]);
});
