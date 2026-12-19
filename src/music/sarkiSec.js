// Şarkı adıyla arama. `!play` ilk sonucu sormadan çalar; şarkı arama kanalı (sarkiKanali.js) resimli ilk beş
// sonucu gösterip kişinin seçmesini bekler.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SectionBuilder, SeparatorBuilder,
  ThumbnailBuilder,
} = require('discord.js');
const { ara } = require('./arama');
const { duzMetin, govde, metin } = require('./kutu');
const { sureMetni } = require('./panel');

const PREFIX = 'ara:';
const EN_COK_SONUC = 5;

async function sarkiAra(sorgu) {
  const { videos = [] } = await ara(sorgu);
  return videos.slice(0, EN_COK_SONUC).map((v) => ({
    videoId: v.videoId, url: v.url, title: v.title, duration: v.seconds || null, author: v.author?.name ?? '',
  }));
}

const bilgi = (s) => [s.duration ? sureMetni(s.duration) : 'Canlı yayın', s.author].filter(Boolean).join(', ');
const bolum = (s, yazi) =>
  new SectionBuilder()
    .addTextDisplayComponents(metin(yazi))
    .setThumbnailAccessory(new ThumbnailBuilder({ media: { url: `https://i.ytimg.com/vi/${s.videoId}/mqdefault.jpg` } }));
const dugme = (id, etiket) => new ButtonBuilder().setCustomId(PREFIX + id).setLabel(etiket).setStyle(ButtonStyle.Secondary);
const satir = (...parcalar) => new ActionRowBuilder().addComponents(...parcalar);

function listeKutusu(sorgu, sonuclar, kim, saniye) {
  return govde(
    new ContainerBuilder()
      .addTextDisplayComponents(metin(`-# ${duzMetin(kim)} aradı: ${duzMetin(sorgu)}`))
      .addSectionComponents(...sonuclar.map((s, i) => bolum(s, `**${i + 1}. ${duzMetin(s.title)}**\n-# ${duzMetin(bilgi(s))}`)))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(metin(`-# Numarasına bas. Seçmezsen bu mesaj ${saniye} saniyede silinir.`))
      .addActionRowComponents(satir(...sonuclar.map((_, i) => dugme(String(i), String(i + 1)))))
  );
}

/** Arayan kişinin seçtiği sıra numarası; süre dolduysa ya da mesaj silindiyse null. */
function secimBekle(mesaj, userId, saniye) {
  return new Promise((coz) => {
    const toplayici = mesaj.createMessageComponentCollector({ time: saniye * 1000 });
    toplayici.on('collect', (i) => {
      if (i.user.id !== userId) {
        i.reply({ content: 'Bu aramayı sen yapmadın, kendi şarkını arayabilirsin.', ephemeral: true }).catch(() => {});
        return;
      }
      i.deferUpdate().catch(() => {});
      coz(Number(i.customId.slice(PREFIX.length)));
      toplayici.stop();
    });
    toplayici.on('end', () => coz(null)); // seçimden sonra etkisizdir
  });
}

module.exports = { sarkiAra, listeKutusu, secimBekle };
