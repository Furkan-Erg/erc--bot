const { AudioPlayerStatus } = require('@discordjs/voice');
const logger = require('../utils/logger');
const musicManager = require('../music/musicManager');
const panel = require('../music/panel');
const { duzMetin, notKutusu } = require('../music/kutu');
const siraTaslagi = require('../music/siraTaslagi');
const { videoIdOf } = require('../music/ytdlp');
const site = require('../web/start');
const help = require('../commands/utility/help');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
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

// "Sırayı düzenle" taslağındaki düğmeler ve "Kaçıncı sıraya?" penceresi. `parca` "taslak:işlem[:yer:video]".
// Sıra yalnız "Kaydet"te değişir; öteki işlemler taslağı değiştirip listeyi yeniler.
async function taslakIslemi(interaction, state, parca) {
  const [id, islem, sayi, videoId] = parca.split(':');
  const { guildId, user } = interaction;
  const taslak = siraTaslagi.bul(state, user.id, id);
  const yenile = (icerik) => interaction.update(icerik).catch(() => {});
  if (!taslak) return yenile(notKutusu('Bu liste eskidi. Panelden **Sırayı düzenle** ile yeniden aç.'));

  // Satır düğmesi yazıldığı andaki şarkıyı taşır; arada liste değiştiyse (çift tıklama) bir şey yapılmaz.
  const yer = Number(sayi);
  const ayniSarki = (sira, vid) => taslak.sira[sira] && (videoIdOf(taslak.sira[sira].url) ?? '') === vid;
  let not;
  switch (islem) {
    case 'yukari':
    case 'asagi':
      if (ayniSarki(yer, videoId)) siraTaslagi.tasi(taslak, yer, islem === 'yukari' ? yer - 1 : yer + 1);
      break;
    case 'sil':
      if (ayniSarki(yer, videoId)) {
        not = `🗑️ **${duzMetin(taslak.sira[yer].title, 100)}** çıkarılacak.`;
        siraTaslagi.sil(taslak, yer);
      }
      break;
    case 'ad':
      return interaction.deferUpdate().catch(() => {});
    case 'sayfa':
      taslak.sayfa = Math.max(0, Math.min(yer, siraTaslagi.sayfaSayisi(taslak) - 1));
      break;
    case 'degistir':
      return interaction.showModal(panel.duzenlePenceresi(taslak.sira, id));
    case 'sirala': {
      const [sira, vid] = interaction.fields.getStringSelectValues('sarki')[0].split(':');
      const hedef = interaction.fields.getStringSelectValues('yer')[0];
      if (!ayniSarki(Number(sira), vid)) break;
      if (hedef === 'cikar') siraTaslagi.sil(taslak, Number(sira));
      else siraTaslagi.tasi(taslak, Number(sira), Number(hedef));
      break;
    }
    case 'kaydet':
      siraTaslagi.kapat(state, user.id);
      musicManager.sirayiDegistir(guildId, (queue) => siraTaslagi.uygula(taslak, queue));
      await yenile(notKutusu('✅ Sıra kaydedildi.'));
      return interaction.channel?.send(panel.yeniSiraMesaji(taslak.ad, state.queue)).catch(() => {});
    case 'iptal':
      siraTaslagi.kapat(state, user.id);
      musicManager.refreshPanel(guildId); // "düzenliyor" yazısı kalksın
      return yenile(notKutusu('Değişiklikler iptal edildi, sıra aynı kaldı.'));
    default:
      break;
  }
  return yenile(panel.siraKartlari(taslak, not, siraTaslagi.duzenleyenler(state, user.id)));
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
      if (aksiyon.startsWith('t:')) {
        await taslakIslemi(interaction, state, aksiyon.slice('t:'.length));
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
          const ad = interaction.member?.displayName ?? interaction.user.username ?? 'Biri';
          const taslak = siraTaslagi.ac(state, { id: interaction.user.id, ad });
          const kartlar = panel.siraKartlari(taslak, null, siraTaslagi.duzenleyenler(state, interaction.user.id));
          await interaction.reply({ ...kartlar, flags: kartlar.flags | MessageFlags.Ephemeral }).catch(() => {});
          musicManager.refreshPanel(guildId); // panelde "düzenliyor" yazısı çıksın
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
