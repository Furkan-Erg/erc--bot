// Discord'a bağlanmaz: gerçek ses oynatıcısı, sahte sunucu ve kanal nesneleriyle denenir.
process.env.DISCORD_TOKEN ||= 'test';
process.env.VOICE_BAGLANTI_BEKLEME_MS = '3000';

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { AudioPlayerStatus, StreamType, createAudioResource, entersState } = require('@discordjs/voice');
const musicManager = require('../src/music/musicManager');
const voiceStateUpdate = require('../src/events/voiceStateUpdate');

const BOT = 'bot';
const kanalAc = (id) => ({ id, name: id, guild: null, members: { filter: () => ({ size: 1 }) }, permissionsFor: () => null });
const metinKanali = { send: async () => ({ delete: async () => {}, edit: async () => {} }) };

// A çalıyor, B ve C sırada.
async function oturumAc(kanal) {
  const guild = {
    id: 'g',
    name: 'g',
    members: { me: { id: BOT, voice: { channel: kanal } } },
    voiceAdapterCreator: () => ({ sendPayload: () => true, destroy: () => {} }),
  };
  kanal.guild = guild;
  musicManager.enqueueMany(guild, kanal, metinKanali, ['A', 'B', 'C'].map((title) => ({ title, url: title })));
  const state = musicManager.getState('g');
  state.player.behaviors.noSubscriber = 'play'; // dinleyen bağlantı yok; oynatıcı kendiliğinden duraklamasın
  const paketler = Readable.from((function* () { for (;;) yield Buffer.from([0xf8, 0xff, 0xfe]); })(), { objectMode: true });
  state.player.play(createAudioResource(paketler, { inputType: StreamType.Opus }));
  await entersState(state.player, AudioPlayerStatus.Playing, 2000);
  return { guild, state };
}

afterEach(() => musicManager.stop('g'));

test('skip: duraklatılmış şarkı hemen atlanır', async () => {
  const { state } = await oturumAc(kanalAc('k1'));
  musicManager.pause('g');
  assert.equal(state.player.state.status, AudioPlayerStatus.Paused);
  musicManager.skip('g');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(state.current.title, 'B');
  assert.deepEqual(state.queue.map((t) => t.title), ['C']);
});

test('skip: çalan şarkıda yalnız bir şarkı atlanır', async () => {
  const { state } = await oturumAc(kanalAc('k1'));
  musicManager.skip('g');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(state.current.title, 'B');
  assert.deepEqual(state.queue.map((t) => t.title), ['C']);
});

test('müzik komutları yalnız botla aynı ses kanalındakilere açık', async () => {
  const botKanali = kanalAc('k1');
  const { guild, state } = await oturumAc(botKanali);
  const calistir = async (ad, channel) => {
    let yanit;
    await require(`../src/commands/music/${ad}`).execute({
      guild,
      guildId: 'g',
      member: { voice: { channel } },
      options: { getString: () => null },
      reply: async (p) => (yanit = p),
    });
    return yanit.embeds[0].toJSON().description;
  };

  for (const ad of ['pause', 'resume', 'skip', 'shuffle', 'loop', 'stop']) {
    for (const kanal of [null, kanalAc('k2')]) {
      assert.match(await calistir(ad, kanal), /aynı sesli kanalda/, ad);
    }
  }
  assert.equal(musicManager.getState('g'), state);
  assert.equal(state.player.state.status, AudioPlayerStatus.Playing);
  assert.equal(state.loop, 'kapali');
  assert.equal(state.current.title, 'A');

  for (const ad of ['pause', 'resume', 'shuffle', 'loop', 'skip', 'stop']) {
    assert.doesNotMatch(await calistir(ad, botKanali), /aynı sesli kanalda/, ad);
  }
  assert.equal(musicManager.getState('g'), undefined);
});

test('sırayı düzenle: düğme yalnız basana kart listesi açar, ✖ şarkıyı sıradan çıkarır, kartlar yenilenir', async () => {
  const kanal = kanalAc('k1');
  const { guild, state } = await oturumAc(kanal);
  state.queue = ['b', 'c', 'd'].map((h) => ({ title: h, url: `https://www.youtube.com/watch?v=${h.repeat(11)}`, duration: 75, requestedBy: 'pyo' }));
  const { MessageFlags } = require('discord.js');
  const interactionCreate = require('../src/events/interactionCreate');
  let mesaj;
  const islem = (customId) => interactionCreate.execute({
    customId, guildId: 'g', guild, user: { id: '7' }, member: { voice: { channel: kanal } },
    isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false,
    reply: async (p) => (mesaj = p), update: async (p) => (mesaj = p),
  });
  const kartlar = () => mesaj.components[0].toJSON().components.filter((p) => p.type === 9);
  const xIdleri = () => kartlar().map((k) => k.accessory.custom_id);

  await islem('music:duzenle');
  assert.ok(mesaj.flags & MessageFlags.Ephemeral);
  assert.equal(kartlar()[1].components[0].content, '**2. c** (1:15)\n-# ekleyen: pyo');
  assert.deepEqual(xIdleri(), ['music:sil:0:bbbbbbbbbbb', 'music:sil:1:ccccccccccc', 'music:sil:2:ddddddddddd']);

  const eskiX = xIdleri()[1];
  await islem(eskiX);
  assert.deepEqual(state.queue.map((t) => t.title), ['b', 'd']);
  assert.match(mesaj.components[0].toJSON().components[0].content, /c\*\* sıradan çıkarıldı/);
  assert.deepEqual(xIdleri(), ['music:sil:0:bbbbbbbbbbb', 'music:sil:1:ddddddddddd']);
  await islem(eskiX); // eski kartın ✖'i başka şarkıyı silmez
  assert.deepEqual(state.queue.map((t) => t.title), ['b', 'd']);
  assert.match(mesaj.components[0].toJSON().components[0].content, /artık sırada değil/);
});

test('sırayı düzenle: "Sırayı değiştir" sırayı gösteren pencere açar, seçilen şarkı seçilen yere taşınır ya da çıkarılır', async () => {
  const kanal = kanalAc('k1');
  const { guild, state } = await oturumAc(kanal);
  const yt = (h) => ({ title: h, url: `https://www.youtube.com/watch?v=${h.repeat(11)}` });
  state.queue = ['b', 'c', 'd', 'e', 'f'].map(yt);
  const sira = () => state.queue.map((t) => t.title).join('');
  const panel = require('../src/music/panel');
  const interactionCreate = require('../src/events/interactionCreate');
  const islem = (customId, ek = {}) => interactionCreate.execute({
    customId, guildId: 'g', guild, user: { id: '7', username: 'pyo' }, member: { voice: { channel: kanal } },
    isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false, ...ek,
  });

  const sonSatir = panel.build(state).components[0].toJSON().components.at(-1).components;
  assert.deepEqual(sonSatir.map((b) => b.custom_id), ['music:duzenle']);
  let pencere;
  await islem('music:degistir', { showModal: async (m) => (pencere = m.toJSON()) });
  const [liste, sarkiSec, yerSec] = pencere.components;
  assert.equal(liste.content, '1. b\n2. c\n3. d\n4. e\n5. f');
  assert.deepEqual(yerSec.component.options.map((o) => o.label), ['1. sıra (en baş)', '2. sıra', '3. sıra', '4. sıra', '5. sıra (en son)', 'Sıradan çıkar']);

  // Pencereden gönderilen seçim; şarkı değeri pencere açılırkenki listeden gelir.
  const gonder = async (sarkiNo, yer) => {
    let yanit;
    await islem(pencere.custom_id, {
      isButton: () => false, isModalSubmit: () => true, update: async (p) => (yanit = p),
      fields: { getStringSelectValues: (id) => [id === 'sarki' ? sarkiSec.component.options[sarkiNo - 1].value : yer] },
    });
    return yanit.components[0].toJSON().components[0].content; // kartların üstündeki sonuç notu
  };
  assert.match(await gonder(4, '0'), /e\*\* 1\. sıraya alındı/); // 4. şarkı en başa
  assert.equal(sira(), 'ebcdf');
  // Pencere eskidi: listedeki 1. şarkı (b) artık 2. sırada, numara tutmayınca şarkı kimliğiyle bulunur.
  await gonder(1, '4');
  assert.equal(sira(), 'ecdfb');
  await gonder(2, '0');
  assert.equal(sira(), 'cedfb');

  assert.match(await gonder(5, 'cikar'), /f\*\* sıradan çıkarıldı/);
  assert.equal(sira(), 'cedb');
  assert.match(await gonder(5, '0'), /artık sırada değil/);
  assert.equal(sira(), 'cedb');
});

test('bot başka kanala taşınınca kayıtlı kanal güncellenir', async () => {
  const eski = kanalAc('k1');
  const yeni = kanalAc('k2');
  const { guild, state } = await oturumAc(eski);
  const olay = (id, channel) => voiceStateUpdate.execute({ id, guild, channel: eski }, { id, guild, channel });

  olay('baska-uye', yeni); // başkasının taşınması kaydı değiştirmez
  assert.equal(state.voiceChannel, eski);

  guild.members.me.voice.channel = yeni;
  olay(BOT, yeni);
  assert.equal(state.voiceChannel, yeni);

  guild.members.me.voice.channel = null;
  olay(BOT, null); // bağlantı yenilenirken kısa süre kanalsız kalır; son kanal korunur
  assert.equal(state.voiceChannel, yeni);
});
