const { SlashCommandBuilder } = require('discord.js');
const { infoEmbed } = require('../../utils/embeds');
const { siteSatiri } = require('../../music/panel');
const site = require('../../web/start');

module.exports = {
  data: new SlashCommandBuilder().setName('site').setDescription('Müzik, cüzdan ve sıralamayı tarayıcıda aç.'),
  gizli: () => !site.isOpen(), // site kapalıyken komut listesinde görünmez
  async execute(interaction) {
    if (!site.isOpen()) {
      await interaction.reply({ embeds: [infoEmbed('Site şu an kapalı. Bütün komutlar burada çalışmaya devam ediyor.')] });
      return;
    }
    await interaction.reply({
      embeds: [infoEmbed('Şarkının klibi, cüzdanın ve sıralama tarayıcıda. Düğmeye basınca sana özel bağlantı çıkar.')],
      components: [siteSatiri()],
    });
  },
};
