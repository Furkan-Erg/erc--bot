const { AudioPlayerStatus } = require('@discordjs/voice');
const logger = require('../utils/logger');
const musicManager = require('../music/musicManager');
const panel = require('../music/panel');
const { duzMetin } = require('../music/kutu');
const { videoIdOf } = require('../music/ytdlp');
const site = require('../web/start');
const help = require('../commands/utility/help');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { ayniKanaldaMi } = require('../utils/permissions');

async function uyar(interaction, mesaj) {
  await interaction.reply({ content: mesaj, ephemeral: true }).catch(() => {});
}

// Bağlantı basan kişinin hesabıyla açıldığı için herkese açık mesaja konmaz, yalnız ona gösterilir.
async function siteBaglantisiVer(interaction) {
  const url = site.linkFor(interaction.user.id);
  if (!url) return uyar(interaction, 'Site şu an kapalı ya da bu sunucuya açık değil.');
  const ac = new ButtonBuilder().setLabel('Siteyi aç').setStyle(ButtonStyle.Link).setURL(url);
  return interaction
    .reply({
      content: 'Bağlantın hazır. Yalnız sana ait, 5 dakika geçerli; kimseyle paylaşma.',
      components: [new ActionRowBuilder().addComponents(ac)],
      ephemeral: true,
    })
    .catch(() => {});
}

// Çubuğa basınca açılan pencereden gelen "2:30" konumuna gider.
async function konumaGit(interaction, state, videoId) {
  if ((videoIdOf(state.current.url) ?? '') !== videoId) return uyar(interaction, 'Sen yazarken şarkı değişti.');
  if (state.player.state.status === AudioPlayerStatus.Idle) return uyar(interaction, 'Şarkı daha hazırlanıyor, başlayınca tekrar dene.');
  const saniye = panel.konumCoz(interaction.fields.getTextInputValue('an'));
  if (saniye === null) return uyar(interaction, 'Anlayamadım, `2:30` gibi yaz.');
  const { current } = state;
  if (current.duration && saniye >= current.duration) {
    return uyar(interaction, `Şarkı ${panel.sureMetni(current.duration)} sürüyor, daha erken bir yer yaz.`);
  }
  await interaction.deferUpdate().catch(() => {});
  const eskiNot = current.sarmaNotu;
  current.sarmaNotu = `${duzMetin(interaction.user.username)} ${panel.sureMetni(saniye)} konumuna sardı.`;
  if (await musicManager.seekTo(interaction.guildId, saniye)) return undefined;
  current.sarmaNotu = eskiNot;
  return interaction.followUp({ content: 'O konuma gidilemedi.', ephemeral: true }).catch(() => {});
}

// "Sırayı düzenle" penceresindeki işlem. `anahtar` "sıra:video"; pencere şarkının yeni yeriyle yenilenir.
async function siraDuzenle(interaction, state, anahtar, islem) {
  const [sira, videoId] = anahtar.split(/:(.*)/s);
  const sarki = state.queue[musicManager.siradaBul(state, Number(sira), videoId)];
  const yeni = musicManager.siraDuzenle(interaction.guildId, Number(sira), videoId, islem);
  let yanit;
  if (yeni === null) yanit = { content: 'O şarkı artık sırada değil.', components: [] };
  else if (yeni < 0) yanit = { content: `🗑️ **${duzMetin(sarki.title)}** sıradan çıkarıldı.`, components: [] };
  else yanit = panel.duzenleMesaji(state.queue, yeni);
  await interaction.update(yanit).catch(() => {});
}

const panelden = (i) => (i.isButton?.() || i.isStringSelectMenu?.() || i.isModalSubmit?.()) && i.customId.startsWith(panel.PREFIX);

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isButton() && interaction.customId.startsWith(help.PREFIX)) {
      const yeniSayfa = help.sayfa(interaction.client, interaction.customId.slice(help.PREFIX.length));
      await interaction.update(yeniSayfa).catch((err) => logger.warn(`Komut listesi açılamadı: ${err.message}`));
      return;
    }
    if (!panelden(interaction)) return;

    const aksiyon = interaction.customId.slice(panel.PREFIX.length);
    const { guildId } = interaction;
    if (aksiyon === 'site') {
      await siteBaglantisiVer(interaction);
      return;
    }
    const state = musicManager.getState(guildId);

    if (!state || !state.current) {
      await uyar(interaction, 'Bu panel eskimiş, şu an çalan bir şey yok.');
      return;
    }
    if (!ayniKanaldaMi(interaction)) {
      await uyar(interaction, 'Kumandayı kullanmak için botla aynı sesli kanalda olman lazım.');
      return;
    }

    try {
      if (aksiyon.startsWith('konum:')) {
        await konumaGit(interaction, state, aksiyon.slice('konum:'.length));
        return;
      }
      if (aksiyon.startsWith('tasi:')) {
        const [islem, anahtar] = aksiyon.slice('tasi:'.length).split(/:(.*)/s);
        await siraDuzenle(interaction, state, anahtar, islem);
        return;
      }
      if (aksiyon.startsWith('kacinci:')) {
        await interaction.showModal(panel.kacinciPenceresi(state.queue, aksiyon.slice('kacinci:'.length)));
        return;
      }
      if (aksiyon.startsWith('sirano:')) {
        const yazi = interaction.fields.getTextInputValue('no').trim();
        if (!/^\d{1,3}$/.test(yazi) || Number(yazi) < 1) {
          await uyar(interaction, `Sıra numarası yaz, 1 ile ${state.queue.length} arasında.`);
          return;
        }
        await siraDuzenle(interaction, state, aksiyon.slice('sirano:'.length), Number(yazi) - 1);
        return;
      }
      switch (aksiyon) {
        case 'playpause': {
          // Paneli musicManager kendisi güncelliyor; burada sadece tıklamayı onaylıyoruz.
          await interaction.deferUpdate().catch(() => {});
          if (panel.duraklatilmis(state)) musicManager.resume(guildId);
          else musicManager.pause(guildId);
          return;
        }
        case 'konum':
          await interaction.showModal(panel.konumPenceresi(state));
          return;
        case 'sira': {
          const [sira, videoId] = interaction.values[0].split(/:(.*)/s);
          if (!musicManager.siradanGec(guildId, Number(sira), videoId)) {
            await uyar(interaction, 'O şarkı artık sırada değil.');
            return;
          }
          await interaction.deferUpdate().catch(() => {});
          return;
        }
        case 'duzenle': {
          const [sira, videoId] = interaction.values[0].split(/:(.*)/s);
          const yer = musicManager.siradaBul(state, Number(sira), videoId);
          if (yer < 0) {
            await uyar(interaction, 'O şarkı artık sırada değil.');
            return;
          }
          await interaction.reply({ ...panel.duzenleMesaji(state.queue, yer), ephemeral: true }).catch(() => {});
          musicManager.refreshPanel(guildId); // listedeki seçim sıfırlansın, aynı şarkı yeniden seçilebilsin
          return;
        }
        case 'skip': {
          const atlanan = state.current.title;
          // Atlanınca yeni şarkı yeni panel gönderiyor, bu yüzden mesajı güncellemeye çalışmıyoruz.
          await interaction.deferUpdate().catch(() => {});
          musicManager.skip(guildId);
          await interaction.channel.send(`⏭️ ${interaction.user} atladı: **${atlanan}**`).catch(() => {});
          return;
        }
        case 'stop': {
          await interaction.deferUpdate().catch(() => {});
          musicManager.stop(guildId);
          await interaction.channel.send(`⏹️ ${interaction.user} durdurdu, kanaldan çıktım.`).catch(() => {});
          return;
        }
        case 'loop': {
          const mod = musicManager.setLoop(guildId);
          await interaction.reply({ content: `🔁 ${panel.LOOP_ETIKETLERI[mod]}`, ephemeral: true }).catch(() => {});
          return;
        }
        case 'autoplay': {
          const acik = musicManager.toggleAutoplay(guildId);
          const mesaj = acik
            ? '♾️ Otomatik oynatma açıldı: sıra bitince YouTube gibi benzer şarkılarla devam edeceğim.'
            : '♾️ Otomatik oynatma kapatıldı.';
          await interaction.reply({ content: mesaj, ephemeral: true }).catch(() => {});
          return;
        }
        default:
          await uyar(interaction, 'Bu düğme eski bir panelden kalmış, `np` komutuyla yenisini getir.');
      }
    } catch (err) {
      logger.error(`Müzik paneli butonu işlenemedi: ${aksiyon}`, err);
      await uyar(interaction, 'Bir şeyler ters gitti.');
    }
  },
};
