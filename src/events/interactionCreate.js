const logger = require('../utils/logger');
const musicManager = require('../music/musicManager');
const panel = require('../music/panel');
const site = require('../web/start');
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

// +/- adım butonlarıyla saniyeyi ileri/geri kaydırır; hedef negatife düşerse 0'a sabitlenir.
async function seekAdimUygula(interaction, delta) {
  const guildId = interaction.guildId;

  await interaction.deferUpdate().catch(() => {});
  try {
    // Art arda tıklamalar musicManager içinde tek seek'e birleşiyor; hedef saniyeyi o hesaplıyor.
    const basarili = await musicManager.seekBy(guildId, delta);
    if (!basarili) {
      await interaction.followUp({ content: 'Saniyeye gidilemedi.', ephemeral: true }).catch(() => {});
    }
  } catch (err) {
    logger.error('Seek adımı işlenemedi', err);
    await interaction.followUp({ content: 'Bir şeyler ters gitti.', ephemeral: true }).catch(() => {});
  }
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.customId.startsWith(panel.PREFIX)) return;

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

    if (aksiyon.startsWith('seek:')) {
      const delta = Number(aksiyon.slice('seek:'.length));
      await seekAdimUygula(interaction, delta);
      return;
    }

    try {
      switch (aksiyon) {
        case 'playpause': {
          // Paneli musicManager kendisi güncelliyor; burada sadece tıklamayı onaylıyoruz.
          await interaction.deferUpdate().catch(() => {});
          if (panel.duraklatilmis(state)) musicManager.resume(guildId);
          else musicManager.pause(guildId);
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
        case 'shuffle': {
          const kalan = musicManager.shuffle(guildId);
          await interaction.reply({ content: `🔀 Kuyruk karıştırıldı (${kalan} şarkı).`, ephemeral: true }).catch(() => {});
          return;
        }
        default:
          await uyar(interaction, 'Bu butonu tanımıyorum.');
      }
    } catch (err) {
      logger.error(`Müzik paneli butonu işlenemedi: ${aksiyon}`, err);
      await uyar(interaction, 'Bir şeyler ters gitti.');
    }
  },
};
