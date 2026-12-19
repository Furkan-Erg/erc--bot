// Adla aramada seçim: !play listesi ve şarkı-ara kanalı. YouTube ve Discord taklittir.
process.env.DISCORD_TOKEN ||= 'test';
const { test, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');

const arama = require('../src/music/arama');
const video = (n) => ({ videoId: `${n}`.repeat(11), url: `https://www.youtube.com/watch?v=${`${n}`.repeat(11)}`, title: `Şarkı ${n}`, seconds: 60 + n, author: { name: 'Kanal' } });
let sonuclar = [];
mock.method(arama, 'ara', async () => ({ videos: sonuclar })); // sarkiSec yüklenmeden önce

const musicManager = require('../src/music/musicManager');
const play = require('../src/commands/music/play');
const sarkiKanali = require('../src/music/sarkiKanali');

const eklenen = [];
mock.method(musicManager, 'enqueueMany', (_g, _v, _k, sarkilar) => {
  eklenen.push(...sarkilar.map((s) => s.title));
  return true;
});

/** Gönderilen mesajı ve üzerindeki seçim bekleyicisini taklit eder. */
function kanalKur(name = 'müzik') {
  const gonderilen = [];
  const mesaj = {
    silindi: false, icerik: null,
    async edit(p) { mesaj.icerik = p; gonderilen.push(p); return mesaj; },
    async delete() { mesaj.silindi = true; },
    createMessageComponentCollector() {
      const c = new EventEmitter();
      c.stop = (neden = 'user') => c.emit('end', null, neden);
      mesaj.bekleyici = c;
      return c;
    },
  };
  return { name, mesaj, gonderilen, send: async (p) => mesaj.edit(p), sendTyping: async () => {} };
}
const metinler = (p) => JSON.stringify(p.components.map((k) => k.toJSON()));
const basis = (deger, userId = '7', yanitlar = []) => ({
  user: { id: userId }, customId: `ara:${deger}`, values: [String(deger)], isStringSelectMenu: () => false,
  deferUpdate: async () => {}, reply: async (p) => yanitlar.push(p),
});
async function bekleyiciyiBekle(mesaj) {
  while (!mesaj.bekleyici) await new Promise(setImmediate);
  return mesaj.bekleyici;
}
const sesKanali = { id: 'ses', name: 'Genel', joinable: true, speakable: true, permissionsFor: () => ({ has: () => true }) };
const guild = { id: 'g', name: 'Deneme', members: { me: { voice: {} } } };
const user = { id: '7', tag: 'pyo', username: 'pyo' };

function oynat(kanal, sorgu) {
  let mesaj = null;
  return play.execute({
    guild, guildId: 'g', channel: kanal, user, member: { voice: { channel: sesKanali } },
    options: { getString: () => sorgu }, deferReply: async () => {},
    reply: async (p) => (mesaj = await kanal.send(p)),
    editReply: async (p) => (mesaj = mesaj ? await mesaj.edit(p) : await kanal.send(p)),
  });
}

beforeEach(() => {
  eklenen.length = 0;
  sonuclar = [1, 2, 3, 4, 5, 6].map(video);
});

test('!play: süre dolarsa en yakın sonuç, seçilirse seçilen çalar, vazgeçilirse hiçbiri', async () => {
  for (const [yap, beklenen] of [
    [(c) => c.emit('end', null, 'time'), ['Şarkı 1']],
    [(c) => c.emit('collect', basis(3)), ['Şarkı 4']],
    [(c) => c.emit('collect', basis('vazgec')), []],
  ]) {
    eklenen.length = 0;
    const kanal = kanalKur();
    const is = oynat(kanal, 'plastic love');
    yap(await bekleyiciyiBekle(kanal.mesaj));
    await is;
    assert.deepEqual(eklenen, beklenen);
  }
});

test('!play: başkasının basması seçim sayılmaz', async () => {
  const kanal = kanalKur();
  const is = oynat(kanal, 'plastic love');
  const bekleyici = await bekleyiciyiBekle(kanal.mesaj);
  const yanitlar = [];
  bekleyici.emit('collect', basis(2, '99', yanitlar));
  assert.ok(yanitlar[0].ephemeral);
  bekleyici.emit('collect', basis(1));
  await is;
  assert.deepEqual(eklenen, ['Şarkı 2']);
});

test('şarkı-ara: yazılan ad aranır, beş sonuç çıkar, numarası sıraya girer, yazı silinir', async () => {
  const kanal = kanalKur('şarkı-ara');
  let silindi = false;
  const is = sarkiKanali.isle({
    content: 'duman [x]', author: user, channel: kanal, guild, member: { voice: { channel: sesKanali } },
    delete: async () => { silindi = true; },
  });
  const bekleyici = await bekleyiciyiBekle(kanal.mesaj);
  const liste = metinler(kanal.mesaj.icerik);
  assert.ok(liste.includes('5. Şarkı 5') && !liste.includes('Şarkı 6'));
  bekleyici.emit('collect', basis(1));
  await is;
  assert.ok(silindi);
  assert.deepEqual(eklenen, ['Şarkı 2']);
});

test('şarkı-ara: seçilmezse mesaj silinir; sonuç yoksa ve seste değilse söylenir', async () => {
  const yaz = (kanal, channel = sesKanali) =>
    sarkiKanali.isle({ content: 'duman', author: user, channel: kanal, guild, member: { voice: { channel } }, delete: async () => {} });

  const kanal = kanalKur('şarkı-ara');
  const is = yaz(kanal);
  (await bekleyiciyiBekle(kanal.mesaj)).emit('end', null, 'time');
  await is;
  assert.ok(kanal.mesaj.silindi);

  const sessiz = kanalKur('şarkı-ara');
  await yaz(sessiz, null);
  assert.match(metinler(sessiz.mesaj.icerik), /sesli kanal/i);

  sonuclar = [];
  const bos = kanalKur('şarkı-ara');
  await yaz(bos);
  assert.match(metinler(bos.mesaj.icerik), /bulamadım/);
  assert.deepEqual(eklenen, []);
});

test('şarkı-ara kanalı adından tanınır, başka kanal etkilenmez', () => {
  for (const name of ['şarkı-ara', 'sarki-ara', 'şarkı-ara'.normalize('NFD')]) assert.ok(sarkiKanali.sarkiKanaliMi({ name }), name);
  for (const name of ['müzik', 'sohbet', undefined]) assert.ok(!sarkiKanali.sarkiKanaliMi({ name }));
});
