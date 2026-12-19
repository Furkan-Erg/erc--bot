const { SlashCommandBuilder } = require('discord.js');
const { infoEmbed, warnEmbed } = require('../../utils/embeds');
const musicManager = require('../../music/musicManager');
const { ayniKanaldaMi } = require('../../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder().setName('resume').setDescription('Duraklatılan şarkıya devam et.'),
  async execute(interaction) {
    const state = musicManager.getState(interaction.guildId);
    if (!state || !state.current) {
      await interaction.reply({ embeds: [warnEmbed('Devam ettirecek bir şey yok.')], ephemeral: true });
      return;
    }

    if (!ayniKanaldaMi(interaction)) {
      await interaction.reply({ embeds: [warnEmbed('Bunun için botla aynı sesli kanalda olman lazım.')], ephemeral: true });
      return;
    }

    musicManager.resume(interaction.guildId);
    await interaction.reply({ embeds: [infoEmbed('▶️ Devam ediyoruz.')] });
  },
};
