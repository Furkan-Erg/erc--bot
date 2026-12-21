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

test('sırayı düzenle: oklar ve ✖ yalnız taslağı değiştirir, sıra "Kaydet"te değişir, "İptal" dokunmaz', async () => {
  const kanal = kanalAc('k1');
  const { guild, state } = await oturumAc(kanal);
  const yt = (h) => ({ title: h, url: `https://www.youtube.com/watch?v=${h.repeat(11)}`, duration: 75 });
  state.queue = ['b', 'c', 'd', 'e', 'f'].map(yt);
  const sira = () => state.queue.map((t) => t.title).join('');
  const { MessageFlags } = require('discord.js');
  const panel = require('../src/music/panel');
  const interactionCreate = require('../src/events/interactionCreate');
  let mesaj;
  const sohbet = [];
  const islem = (customId, ek = {}) => interactionCreate.execute({
    customId, guildId: 'g', guild, user: { id: '7', username: 'pyo' }, member: { voice: { channel: kanal } },
    isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false, channel: { send: async (p) => sohbet.push(p) },
    reply: async (p) => (mesaj = p), update: async (p) => (mesaj = p), deferUpdate: async () => {}, ...ek,
  });
  const panelYazisi = () => panel.build(state).components[0].toJSON().components.find((p) => p.type === 10).content;
  const yazi = (m) => m.components[0].toJSON().components[0].content;
  const parcalar = () => mesaj.components[0].toJSON().components;
  const satirlar = () => parcalar().filter((p) => p.type === 1).slice(0, -1).map((s) => s.components);
  const taslak = () => satirlar().map(([, , ad]) => ad.label.split(' ')[1]).join('');
  const dugme = (satir, sutun) => satirlar()[satir][sutun].custom_id; // sütun: 0 yukarı, 1 aşağı, 2 ad, 3 ✖
  const alt = (ad) => parcalar().at(-1).components.find((b) => b.label === ad);

  assert.deepEqual(panel.build(state).components[0].toJSON().components.at(-1).components.map((b) => b.custom_id), ['music:duzenle']);
  await islem('music:duzenle');
  assert.ok(mesaj.flags & MessageFlags.Ephemeral);
  assert.match(panelYazisi(), /✏️ pyo sırayı düzenliyor\.\.\./);

  // Başka biri de açınca ikisi de panelde yazar, ikinci kişinin listesi ilkini söyler.
  const ilkMesaj = mesaj;
  await islem('music:duzenle', { user: { id: '8', username: 'ali' } });
  assert.match(yazi(mesaj), /pyo de şu an düzenliyor/);
  assert.match(panelYazisi(), /✏️ pyo, ali sırayı düzenliyor/);
  mesaj = ilkMesaj;
  assert.deepEqual(satirlar()[1].map((b) => b.emoji?.name ?? b.label), ['🔼', '🔽', '2. c (1:15)', '✖️']);
  assert.ok(satirlar()[0][0].disabled && satirlar()[4][1].disabled && alt('Kaydet').disabled);

  // 4. şarkı (e) iki kez yukarı: her tıklama bir sıra. Aynı düğmeye ikinci tıklama (çift tıklama) bir şey yapmaz.
  const eYukari = dugme(3, 0);
  await islem(eYukari);
  await islem(eYukari);
  assert.equal(taslak(), 'bcedf');
  await islem(dugme(2, 0));
  assert.equal(taslak(), 'becdf');
  await islem(dugme(0, 1)); // b aşağı
  assert.equal(taslak(), 'ebcdf');
  await islem(dugme(4, 3)); // f ✖
  assert.equal(taslak(), 'ebcd');
  assert.match(parcalar()[0].content, /f\*\* çıkarılacak/);
  assert.equal(sira(), 'bcdef'); // kaydedilmeden sıra değişmez
  assert.ok(!alt('Kaydet').disabled);

  // "Kaçıncı sıraya?" penceresi de taslağı değiştirir.
  let pencere;
  await islem(alt('Kaçıncı sıraya?').custom_id, { showModal: async (m) => (pencere = m.toJSON()) });
  assert.equal(pencere.components[0].content, '1. e (1:15)\n2. b (1:15)\n3. c (1:15)\n4. d (1:15)');
  const sec = pencere.components[1].component.options[3].value; // d
  await islem(pencere.custom_id, { isButton: () => false, isModalSubmit: () => true, fields: { getStringSelectValues: (id) => [id === 'sarki' ? sec : '0'] } });
  assert.equal(taslak(), 'debc');

  // Liste açıkken biri şarkı ekledi, e çaldı: kaydedince eklenen sona kalır, çalınan geri gelmez.
  state.queue = state.queue.filter((t) => t.title !== 'e');
  state.queue.push(yt('g'));
  await islem(alt('Kaydet').custom_id);
  assert.equal(sira(), 'dbcg');
  assert.match(parcalar()[0].content, /Sıra kaydedildi/);
  assert.equal(yazi(sohbet[0]), '↕️ **pyo** sırayı düzenledi. Yeni sıra:\n1. d (1:15)\n2. b (1:15)\n3. c (1:15)\n4. g (1:15)');
  assert.match(panelYazisi(), /✏️ ali sırayı düzenliyor/);

  // Yeni liste, değişiklik, İptal: sıra aynı kalır; kapanan listenin düğmeleri artık bir şey yapmaz.
  await islem('music:duzenle');
  const dAsagi = dugme(0, 1);
  await islem(dAsagi);
  await islem(alt('İptal').custom_id);
  assert.equal(sira(), 'dbcg');
  assert.equal(sohbet.length, 1); // iptal sohbete yazmaz
  await islem(dAsagi);
  assert.equal(sira(), 'dbcg');
  assert.match(parcalar()[0].content, /eskidi/);
});

test('sırayı düzenle: uzun sıra sayfalara bölünür, taşınan şarkıyı sayfa izler', () => {
  const siraTaslagi = require('../src/music/siraTaslagi');
  const sarkilar = Array.from({ length: 14 }, (_, i) => ({ title: `s${i + 1}` }));
  const state = { queue: sarkilar };
  const taslak = siraTaslagi.ac(state, { id: '9', ad: 'pyo' });
  assert.equal(siraTaslagi.sayfaSayisi(taslak), 3);
  siraTaslagi.tasi(taslak, 6, 5); // 7. şarkı yukarı: 1. sayfaya geçer, sayfa onu gösterir
  assert.equal(taslak.sayfa, 0);
  siraTaslagi.tasi(taslak, 5, 99); // sınır dışı: en sona
  assert.equal(taslak.sira.at(-1).title, 's7');
  assert.equal(taslak.sayfa, 2);
  for (let i = 0; i < 2; i++) siraTaslagi.sil(taslak, 13 - i);
  assert.equal(taslak.sayfa, 1); // son sayfa boşalınca bir önceki

  // 10 dakika dokunulmayan liste "düzenliyor"dan düşer ve düğmeleri eskir.
  const sonra = Date.now() + siraTaslagi.ZAMAN_ASIMI_MS + 1;
  assert.deepEqual(siraTaslagi.duzenleyenler(state), ['pyo']);
  assert.equal(siraTaslagi.bul(state, '9', taslak.id, sonra), null);
  assert.deepEqual(siraTaslagi.duzenleyenler(state, null, sonra), []);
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
