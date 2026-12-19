// Şarkı adıyla yapılan aramada sonuçları gösterip kişinin seçmesini bekler. İki görünümü var:
// `!play`de en yakın sonuç ve liste, şarkı arama kanalında (sarkiKanali.js) resimli ilk beş sonuç.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SectionBuilder, SeparatorBuilder,
  StringSelectMenuBuilder, ThumbnailBuilder,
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

function enYakinKutusu([ilk, ...digerleri], saniye) {
  const kutu = new ContainerBuilder()
    .addSectionComponents(bolum(ilk, `-# En yakın sonuç\n### ${duzMetin(ilk.title)}\n${duzMetin(bilgi(ilk))}`))
    .addActionRowComponents(satir(dugme('0', 'Bunu çal'), dugme('vazgec', 'Vazgeç')));
  if (digerleri.length > 0) {
    const liste = new StringSelectMenuBuilder()
      .setCustomId(`${PREFIX}liste`)
      .setPlaceholder('Başka bir sonuç seç')
      .addOptions(digerleri.map((s, i) => ({ label: s.title.slice(0, 100), description: bilgi(s).slice(0, 100), value: String(i + 1) })));
    kutu.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(satir(liste));
  }
  return govde(kutu.addTextDisplayComponents(metin(`-# ${saniye} saniye içinde seçmezsen en yakın sonuç çalar.`)));
}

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

/** Arayan kişinin seçtiği sıra numarası; vazgeçtiyse ya da mesaj silindiyse 'vazgec', süre dolduysa 'sure'. */
function secimBekle(mesaj, userId, saniye) {
  return new Promise((coz) => {
    const toplayici = mesaj.createMessageComponentCollector({ time: saniye * 1000 });
    toplayici.on('collect', (i) => {
      if (i.user.id !== userId) {
        i.reply({ content: 'Bu aramayı sen yapmadın, kendi şarkını arayabilirsin.', ephemeral: true }).catch(() => {});
        return;
      }
      i.deferUpdate().catch(() => {});
      const deger = i.isStringSelectMenu() ? i.values[0] : i.customId.slice(PREFIX.length);
      coz(deger === 'vazgec' ? deger : Number(deger));
      toplayici.stop();
    });
    toplayici.on('end', (_, neden) => coz(neden === 'time' ? 'sure' : 'vazgec')); // seçimden sonra etkisizdir
  });
}

module.exports = { sarkiAra, enYakinKutusu, listeKutusu, secimBekle };
