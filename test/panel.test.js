// Discord'daki müzik paneli: içeriği, site düğmesinin isteğe bağlı olması ve bağlantının yalnız basana gösterilmesi.
process.env.DISCORD_TOKEN ||= 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const site = require('../src/web/start');
const panel = require('../src/music/panel');
const interactionCreate = require('../src/events/interactionCreate');

const durum = (saniye, ek = {}) => ({
  current: { title: 'Plastic Love', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', duration: 100, requestedBy: 'pyo', seekOffsetMs: saniye * 1000, ...ek },
  queue: [], loop: 'kapali', autoplay: false, player: { state: { status: 'playing', resource: { playbackDuration: 0 } } },
});
const embed = (state) => panel.build(state).embeds[0].toJSON();
const dugmeler = (state) => panel.build(state).components.map((s) => s.toJSON().components.map((b) => b.custom_id));

test('panel: kapak resmi ve konumu gösteren çubuk', () => {
  const e = embed(durum(50));
  assert.equal(e.image.url, 'https://i.ytimg.com/vi/aaaaaaaaaaa/mqdefault.jpg');
  assert.match(e.description, /^`0:50 ━{9}●─{8} 1:40`/);
  assert.match(embed(durum(0)).description, /^`0:00 ●─{17} 1:40`/);
  assert.match(embed(durum(130)).description, /━{17}● 1:40`/); // konum süreyi aşsa da taşmaz
  for (const duration of [null, 0, undefined]) assert.match(embed(durum(65, { duration })).description, /^`1:05`/);
  assert.equal(embed(durum(1, { url: 'https://ornek.com/a.mp3' })).image, undefined);
});

test('panel: site kapalıyken eksiksiz çalışır, düğme yalnız site açıkken eklenir', (t) => {
  const sitesiz = dugmeler(durum(1));
  assert.ok(!sitesiz.flat().includes('music:site'));
  t.mock.method(site, 'isOpen', () => true);
  assert.deepEqual(dugmeler(durum(1)), [...sitesiz, ['music:site']]);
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
