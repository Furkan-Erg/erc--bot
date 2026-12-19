// İlk şarkıda normal ve hızlı isteğin yarışması, sesin kanala bağlanırken istenmesi. yt-dlp ve Discord taklittir.
process.env.DISCORD_TOKEN ||= 'test';
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const ytdlp = require('../src/music/ytdlp');
const musicManager = require('../src/music/musicManager');

const DOGRULAMA = "ERROR: [youtube] x: Sign in to confirm you're not a bot.";
const bekle = (ms = 100) => new Promise((r) => setTimeout(r, ms));
const durum = () => musicManager.getState('g');
afterEach(() => musicManager.stop('g'));

/** Bir şarkı başlatır. Dönen istekler elle sonuçlandırılır: `ver()` ses, `dus(hata)` hata. */
function baslat(t) {
  const istekler = [];
  const yazilar = [];
  t.mock.method(ytdlp, 'createStream', (_url, onError, istemci) => {
    const stream = new PassThrough();
    const istek = {
      istemci,
      olduruldu: false,
      ver() { stream.bytesRead = 8000; stream.write(Buffer.alloc(8000)); },
      dus(hata) { onError(new Error(hata)); stream.end(); },
    };
    istekler.push(istek);
    return { stream, kill() { istek.olduruldu = true; stream.end(); }, stderrSon: () => '', kapandi: Promise.resolve() };
  });
  const textChannel = { async send(icerik) { if (typeof icerik === 'string') yazilar.push(icerik); return { async edit() {}, async delete() {} }; } };
  const kanal = { id: 'k', name: 'k', members: { filter: () => ({ size: 1 }) }, permissionsFor: () => null };
  const guild = { id: 'g', name: 'g', members: { me: { voice: { channel: kanal } } }, voiceAdapterCreator: () => ({ sendPayload: () => true, destroy() {} }) };
  kanal.guild = guild;
  musicManager.enqueueMany(guild, kanal, textChannel, [{ title: 'A', url: 'https://youtu.be/aaaaaaaaaaa', duration: null }]);
  return { istekler, yazilar, baglan: async () => { durum().connection.emit('ready'); await bekle(); } };
}
const caliyor = () => durum().player.state.status !== 'idle';

test('ses, kanala bağlanmadan istenir; hızlı istek önce gelirse o çalar, normal istek kapatılır', async (t) => {
  const { istekler, yazilar, baglan } = baslat(t);
  assert.deepEqual(istekler.map((i) => i.istemci), [null, ytdlp.HIZLI_ISTEMCI]); // bağlantı daha kurulmadı
  istekler[1].ver();
  await bekle();
  assert.ok(!caliyor());
  await baglan();
  assert.ok(caliyor());
  assert.deepEqual(istekler.map((i) => i.olduruldu), [true, false]);
  assert.deepEqual(yazilar, []);
});

test('normal istek önce gelirse ya da hızlı istek düşerse normal çalar', async (t) => {
  const { istekler, yazilar, baglan } = baslat(t);
  await baglan();
  istekler[1].dus('Requested format is not available');
  await bekle();
  assert.ok(!caliyor());
  istekler[0].ver();
  await bekle();
  assert.ok(caliyor());
  assert.ok(!istekler[0].olduruldu);
  assert.deepEqual(yazilar, []);
});

test('normal istek doğrulamaya takılsa da hızlı istek açarsa yeniden denenmez', async (t) => {
  const { istekler, yazilar, baglan } = baslat(t);
  await baglan();
  istekler[0].dus(DOGRULAMA);
  await bekle();
  istekler[1].ver();
  await bekle();
  assert.ok(caliyor());
  assert.equal(istekler.length, 2);
  assert.deepEqual(yazilar, []);
});

test('hızlı istek 403 alırsa bir kez daha istenir, yol kapanmaz', async (t) => {
  const { istekler, baglan } = baslat(t);
  await baglan();
  istekler[1].dus('HTTP Error 403: Forbidden');
  await bekle();
  assert.deepEqual(istekler.map((i) => i.istemci), [null, ytdlp.HIZLI_ISTEMCI, ytdlp.HIZLI_ISTEMCI]);
  istekler[2].dus('HTTP Error 403: Forbidden');
  await bekle();
  assert.equal(istekler.length, 3);
  istekler[0].ver();
  await bekle();
  assert.ok(caliyor());
  musicManager.stop('g');
  t.mock.restoreAll();
  assert.equal(baslat(t).istekler.length, 2);
});

test('bağlanırken durdurulursa iki istek de kapatılır', async (t) => {
  const { istekler, yazilar } = baslat(t);
  musicManager.stop('g');
  await bekle();
  assert.deepEqual(istekler.map((i) => i.olduruldu), [true, true]);
  assert.deepEqual(yazilar, []);
});

// En sonda: hızlı yolu bu süreçte kapatır.
test('YouTube hızlı isteği reddederse sonraki şarkıda hiç denenmez; ikisi de düşerse normalin sebebi yazılır', async (t) => {
  const { istekler, yazilar, baglan } = baslat(t);
  await baglan();
  istekler[1].dus(DOGRULAMA);
  istekler[0].dus('Video unavailable');
  await bekle();
  assert.match(yazilar[0], /kaldırılmış ya da gizli/);
  musicManager.stop('g');
  t.mock.restoreAll();
  assert.deepEqual(baslat(t).istekler.map((i) => i.istemci), [null]);
});
