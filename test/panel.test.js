// Discord'daki müzik paneli: içeriği, çubuktan sarma, sıradan seçme ve isteğe bağlı site düğmesi.
process.env.DISCORD_TOKEN ||= 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const site = require('../src/web/start');
const panel = require('../src/music/panel');
const musicManager = require('../src/music/musicManager');
const interactionCreate = require('../src/events/interactionCreate');

const sarki = (id, ek = {}) => ({ title: `Şarkı ${id}`, url: `https://www.youtube.com/watch?v=${id.repeat(11)}`, duration: 100, requestedBy: 'pyo', ...ek });
const durum = (saniye, ek = {}, queue = []) => ({
  current: sarki('a', { seekOffsetMs: saniye * 1000, ...ek }),
  queue, loop: 'kapali', autoplay: false, player: { state: { status: 'playing', resource: { playbackDuration: 0 } } },
});
const kutu = (state) => panel.build(state).components[0].toJSON().components;
const satirlar = (state) => kutu(state).filter((p) => p.type === 1).map((s) => s.components);
const idler = (state) => satirlar(state).map((s) => s.map((b) => b.custom_id));
const cubuk = (state) => satirlar(state)[0][1].label;

test('panel: kapak, duraklat + çubuk + atla satırı, altında benzerleri + döngü + durdur', () => {
  const [resim, yazi] = kutu(durum(50));
  assert.equal(resim.items[0].media.url, 'https://i.ytimg.com/vi/aaaaaaaaaaa/mqdefault.jpg');
  assert.match(yazi.content, /Şarkı a\]\(https:\/\/www\.youtube\.com\/watch\?v=aaaaaaaaaaa\)/);
  assert.deepEqual(idler(durum(1)), [
    ['music:playpause', 'music:konum', 'music:skip'],
    ['music:autoplay', 'music:loop', 'music:stop'],
  ]);
  assert.notEqual(kutu(durum(1, { url: 'https://ornek.com/a.mp3' }))[0].type, 12); // YouTube değilse kapak yok
});

test('panel: çubuk konumu gösterir, taşmaz, uzun sürede kısalır', () => {
  assert.equal(cubuk(durum(0)), `0:00 ●${'─'.repeat(12)} 1:40`);
  assert.equal(cubuk(durum(50)), `0:50 ${'━'.repeat(6)}●${'─'.repeat(6)} 1:40`);
  assert.equal(cubuk(durum(130)), `2:10 ${'━'.repeat(12)}● 1:40`);
  assert.equal(cubuk(durum(4000, { duration: 10938 })), `1:06:40 ${'━'.repeat(3)}●${'─'.repeat(5)} 3:02:18`);
  for (const duration of [null, 0, undefined]) assert.equal(cubuk(durum(65, { duration })), '1:05');
});

test('panel: başlıktaki köşeli parantez ve yıldız bağlantıyı bozmaz', () => {
  const { content } = kutu(durum(1, { title: 'A [Official] *B*' }))[1];
  assert.ok(content.startsWith('### [A (Official) \\*B\\*]('), content);
});

test('panel: site kapalıyken eksiksiz çalışır, düğme yalnız site açıkken eklenir', (t) => {
  assert.ok(!idler(durum(1)).flat().includes('music:site'));
  t.mock.method(site, 'isOpen', () => true);
  assert.equal(idler(durum(1))[1].at(-1), 'music:site');
});

test('panel: sıra listesi Discord sınırını aşmaz', () => {
  const uzun = Array.from({ length: 40 }, () => sarki('b', { title: 'x'.repeat(300) }));
  const [liste] = satirlar(durum(1, {}, uzun)).at(-2);
  assert.equal(liste.options.length, 25);
  assert.ok(liste.options.every((o) => o.label.length <= 100 && o.description.length <= 100));
  assert.equal(new Set(liste.options.map((o) => o.value)).size, 25);

  // "Sırayı düzenle" penceresi de: 25 şarkı, 25 seçenek, en son sıra ve çıkarma her zaman seçilebilir.
  const [yazi, sarkilar, yerler] = panel.duzenlePenceresi(uzun).toJSON().components;
  assert.ok(yazi.content.length <= 4000 && yazi.content.endsWith('ve 15 şarkı daha'));
  assert.equal(sarkilar.component.options.length, 25);
  assert.equal(yerler.component.options.length, 25);
  assert.deepEqual(yerler.component.options.slice(-2).map((o) => o.value), ['39', 'cikar']);

  // Kart listesi de Discord'un mesaj başına 40 bileşen sınırında kalır.
  const say = (p) => 1 + (p.components ?? []).reduce((t, c) => t + say(c), 0) + (p.accessory ? 1 : 0);
  const kartlar = panel.siraKartlari(require('../src/music/siraTaslagi').ac({ queue: uzun }, { id: '7', ad: 'pyo' })).components[0].toJSON();
  assert.ok(say(kartlar) <= 40, String(say(kartlar)));
  assert.match(kartlar.components[0].content, /Sayfa 1\/7/);
  assert.ok(kartlar.components.slice(1, -1).every((s) => s.components[2].label.length <= 80));
});

test('konumCoz: dakika, saat ve saniye yazımları', () => {
  const beklenen = { '2:30': 150, ' 2.30 ': 150, 90: 90, '1:02:30': 3750, '0:05': 5, '2:5': 125 };
  for (const [yazi, saniye] of Object.entries(beklenen)) assert.equal(panel.konumCoz(yazi), saniye, yazi);
  for (const yazi of ['', 'abc', '2:75', '-5', '1:2:3:4', '2:']) assert.equal(panel.konumCoz(yazi), null, yazi);
});

/** Botla aynı kanaldaki birinin panelden yaptığı işlem. */
function islem(customId, ek = {}) {
  const yanitlar = [];
  const kanal = { id: 'ses' };
  return {
    yanitlar, customId, guildId: 'g', user: { id: '7', username: 'pyo' },
    member: { voice: { channel: kanal, channelId: 'ses' } },
    guild: { id: 'g', members: { me: { voice: { channel: kanal, channelId: 'ses' } } } },
    isButton: () => false, isStringSelectMenu: () => false, isModalSubmit: () => false,
    reply: async (p) => yanitlar.push(p), followUp: async (p) => yanitlar.push(p), deferUpdate: async () => {},
    ...ek,
  };
}

test('çubuk: pencere açılır, yazılan konuma gidilir, yanlış yazım ve değişen şarkı sarmaz', async (t) => {
  const state = durum(10);
  t.mock.method(musicManager, 'getState', () => state);
  const gidilen = [];
  t.mock.method(musicManager, 'seekTo', async (_, saniye) => gidilen.push(saniye) > 0);

  let pencere;
  await interactionCreate.execute(islem('music:konum', { isButton: () => true, showModal: async (m) => (pencere = m.toJSON()) }));
  assert.equal(pencere.custom_id, 'music:konum:aaaaaaaaaaa');

  const yaz = async (an, customId = pencere.custom_id) => {
    const i = islem(customId, { isModalSubmit: () => true, fields: { getTextInputValue: () => an } });
    await interactionCreate.execute(i);
    return i.yanitlar;
  };
  assert.deepEqual(await yaz('1:20'), []);
  assert.deepEqual(gidilen, [80]);
  assert.match(kutu(state)[1].content, /pyo 1:20 konumuna sardı/);

  for (const [an, id] of [['abc'], ['1:40'], ['0:30', 'music:konum:bbbbbbbbbbb']]) {
    const [yanit] = await yaz(an, id);
    assert.ok(yanit.ephemeral, an);
  }
  assert.deepEqual(gidilen, [80]);

  const uzakta = islem(pencere.custom_id, { isModalSubmit: () => true, member: { voice: { channel: null, channelId: null } }, fields: { getTextInputValue: () => '0:30' } });
  await interactionCreate.execute(uzakta);
  assert.ok(uzakta.yanitlar[0].ephemeral);
  assert.deepEqual(gidilen, [80]);
});

test('"Sitede aç": şarkı çalmasa ve kişi kanalda olmasa da bağlantı yalnız basana gider', async (t) => {
  const yanitlar = [];
  const bas = () => interactionCreate.execute({ isButton: () => true, customId: 'music:site', guildId: 'g', user: { id: '7' }, reply: async (p) => yanitlar.push(p) });
  await bas(); // site kapalı
  t.mock.method(site, 'linkFor', (id) => `https://bot.ornek.com/giris?bilet=${id}`);
  await bas();
  assert.match(yanitlar[0].content, /kapalı/);
  assert.equal(yanitlar[1].components[0].toJSON().components[0].url, 'https://bot.ornek.com/giris?bilet=7');
  assert.ok(yanitlar.every((y) => y.ephemeral));
});
