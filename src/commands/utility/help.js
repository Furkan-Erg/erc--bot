const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SectionBuilder, SeparatorBuilder, escapeMarkdown } = require('discord.js');
const config = require('../../config');
const { errorEmbed } = require('../../utils/embeds');
const { govde, metin } = require('../../music/kutu');

// Düğme id'leri; interactionCreate bunlarla listenin sayfasını değiştirir. Arkasına kategori klasörü gelir.
const PREFIX = 'help:';
const ANA_SAYFA = 'ana';

const KATEGORILER = [
  { klasor: 'music', baslik: '🎵 Müzik', adlar: ['muzik', 'müzik', 'music'] },
  { klasor: 'games', baslik: '🎮 Oyunlar', adlar: ['oyunlar', 'oyun', 'games'] },
  { klasor: 'ekonomi', baslik: '💰 Ekonomi', adlar: ['ekonomi', 'para'] },
  { klasor: 'fun', baslik: '🎉 Eğlence', adlar: ['eglence', 'eğlence', 'fun'] },
  { klasor: 'meme', baslik: '🖼️ Meme', adlar: ['meme'] },
  { klasor: 'utility', baslik: '🧰 Yardımcı', adlar: ['yardimci', 'yardımcı', 'utility'] },
  { klasor: 'moderation', baslik: '🛡️ Moderasyon', adlar: ['moderasyon', 'moderation', 'mod'] },
];

function formatUsage(command) {
  const options = command.data.toJSON().options || [];
  const args = options.map((opt) => (opt.required ? `<${opt.name}>` : `[${opt.name}]`)).join(' ');
  return `${config.prefix}${command.data.name}${args ? ` ${args}` : ''}`;
}

function kategoriBul(girdi) {
  const aranan = girdi.toLocaleLowerCase('tr-TR');
  return KATEGORILER.find((k) => k.adlar.includes(aranan)) || null;
}

function kategoridekiler(client, klasor) {
  return [...client.commands.values()]
    .filter((c) => c.category === klasor && !c.gizli?.())
    .sort((a, b) => a.data.name.localeCompare(b.data.name));
}

const dugme = (sayfa, etiket) =>
  new ButtonBuilder().setCustomId(PREFIX + sayfa).setLabel(etiket).setStyle(ButtonStyle.Secondary);
const dugmeSatiri = (...dugmeler) => new ActionRowBuilder().addComponents(...dugmeler);

// "**!play** <sarki>"
const kullanim = (command) => escapeMarkdown(formatUsage(command)).replace(/^\S+/, '**$&**');

// Her bölüm bir satır: adı, komutları ve açıklamalarını açan düğme.
function anaSayfa(client) {
  const bolumler = KATEGORILER.map((k) => ({ ...k, komutlar: kategoridekiler(client, k.klasor) })).filter((k) => k.komutlar.length > 0);
  const toplam = bolumler.reduce((n, k) => n + k.komutlar.length, 0);
  return govde(
    new ContainerBuilder()
      .addTextDisplayComponents(metin(`## Komutlar\nToplam ${toplam} komut var, hepsinin başına \`${config.prefix}\` koyulur. Ne işe yaradıklarını görmek için bölümü aç.`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addSectionComponents(
        ...bolumler.map((k) =>
          new SectionBuilder()
            .addTextDisplayComponents(metin(`**${k.baslik}**\n-# ${k.komutlar.map((c) => c.data.name).join(', ')}`))
            .setButtonAccessory(dugme(k.klasor, `${k.komutlar.length} komut`))
        )
      )
  );
}

function kategoriSayfasi(client, { klasor, baslik }) {
  const satirlar = kategoridekiler(client, klasor).map((c) => `${kullanim(c)}\n-# ${c.data.description}`);
  return govde(
    new ContainerBuilder()
      .addTextDisplayComponents(metin(`## ${baslik}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(metin(satirlar.join('\n') || 'Bu bölümde komut yok.'))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(metin('-# <zorunlu>, [isteğe bağlı]. Kişileri @ ile etiketle, birden çok kelimeyi "tırnak" içine al.'))
      .addActionRowComponents(dugmeSatiri(dugme(ANA_SAYFA, 'Bütün bölümler')))
  );
}

function komutSayfasi(komut) {
  const kategori = KATEGORILER.find((k) => k.klasor === komut.category);
  return govde(
    new ContainerBuilder()
      .addTextDisplayComponents(metin(`### ${kullanim(komut)}\n${komut.data.description}`))
      .addActionRowComponents(dugmeSatiri(dugme(kategori.klasor, kategori.baslik), dugme(ANA_SAYFA, 'Bütün bölümler')))
  );
}

/** Düğmeye basılınca açılacak sayfa. */
function sayfa(client, id) {
  const kategori = KATEGORILER.find((k) => k.klasor === id);
  return kategori ? kategoriSayfasi(client, kategori) : anaSayfa(client);
}

module.exports = {
  PREFIX,
  KATEGORILER,
  formatUsage,
  sayfa,
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Komutları listele. Kategori ya da komut adı verirsen detay gösterir.')
    .addStringOption((opt) => opt.setName('konu').setDescription('Kategori veya komut adı').setRequired(false)),
  async execute(interaction) {
    const { client } = interaction;
    const konu = interaction.options.getString('konu');
    if (!konu) {
      await interaction.reply(anaSayfa(client));
      return;
    }
    const komut = client.commands.get(konu.toLowerCase().replace(config.prefix, ''));
    const kategori = kategoriBul(konu);
    if (komut) await interaction.reply(komutSayfasi(komut));
    else if (kategori) await interaction.reply(kategoriSayfasi(client, kategori));
    else await interaction.reply({ embeds: [errorEmbed(`**${konu}** diye bir kategori ya da komut bulamadım.`)] });
  },
};
