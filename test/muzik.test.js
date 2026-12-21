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

test('sırayı düzenle: seçilen şarkı yalnız seçene açılan pencereden taşınır ve çıkarılır', async () => {
  const kanal = kanalAc('k1');
  const { guild, state } = await oturumAc(kanal);
  const yt = (h) => ({ title: h, url: `https://www.youtube.com/watch?v=${h.repeat(11)}` });
  state.queue = ['b', 'c', 'd', 'e', 'f'].map(yt);
  const sira = () => state.queue.map((t) => t.title).join('');
  const panel = require('../src/music/panel');
  const interactionCreate = require('../src/events/interactionCreate');
  const islem = (customId, ek = {}) => ({
    customId, guildId: 'g', guild, user: { id: '7', username: 'pyo' }, member: { voice: { channel: kanal } },
    isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false, ...ek,
  });
  let pencere;
  const bas = async (customId, ek) => {
    await interactionCreate.execute(islem(customId, { update: async (p) => (pencere = p), reply: async (p) => (pencere = p), ...ek }));
    return pencere;
  };
  const dugmeler = () => pencere.components.flatMap((s) => s.toJSON().components);
  const dugme = (ad) => dugmeler().find((d) => d.label === ad);

  // Panelde iki liste var; 4. şarkı (e) düzenlemeye seçilir.
  const listeler = panel.build(state).components[0].toJSON().components.filter((p) => p.type === 1).slice(-2);
  assert.deepEqual(listeler.map((s) => s.components[0].custom_id), ['music:sira', 'music:duzenle']);
  await bas('music:duzenle', { isButton: () => false, isStringSelectMenu: () => true, values: [listeler[1].components[0].options[3].value] });
  assert.ok(pencere.ephemeral);
  assert.match(pencere.content, /^\*\*4\. e\*\*/);

  await bas(dugme('Yukarı').custom_id);
  assert.equal(sira(), 'bcedf');
  await bas(dugme('En başa').custom_id);
  assert.equal(sira(), 'ebcdf');
  assert.ok(dugme('En başa').disabled && dugme('Yukarı').disabled && !dugme('Sona').disabled);
  await bas(dugme('Sona').custom_id);
  assert.equal(sira(), 'bcdfe');
  assert.ok(dugme('Aşağı').disabled);

  // "Kaçıncı sıraya?": 2 yazınca 2. sıraya, sınır dışı sayı en sona, sayı olmayan yazı uyarı.
  let modal;
  await bas(dugme('Kaçıncı sıraya?').custom_id, { showModal: async (m) => (modal = m.toJSON()) });
  const yaz = (no) => bas(modal.custom_id, { isButton: () => false, isModalSubmit: () => true, fields: { getTextInputValue: () => no } });
  await yaz('2');
  assert.equal(sira(), 'becdf');
  const eskiCikar = dugme('Sıradan çıkar').custom_id;
  assert.match((await yaz('abc')).content, /1 ile 5/);
  assert.equal(sira(), 'becdf');

  // Eski penceredeki düğme, şarkı yer değiştirse de doğru şarkıyı bulur; sıradan çıkan şarkıya dokunulmaz.
  state.queue.push(state.queue.shift());
  assert.match((await bas(eskiCikar)).content, /e\*\* sıradan çıkarıldı/);
  assert.equal(sira(), 'cdfb');
  assert.match((await bas(eskiCikar)).content, /artık sırada değil/);
  assert.equal(sira(), 'cdfb');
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
