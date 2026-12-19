const { SlashCommandBuilder } = require('discord.js');
const { infoEmbed } = require('../../utils/embeds');

// Embed alanı en fazla 1024 karakter; bir rol etiketi boşlukla birlikte en çok 25 karakter.
const GOSTERILECEK_ROL = 40;

function rolMetni(member) {
  const roller = member?.roles.cache.map((r) => r.toString()) ?? [];
  const fazla = roller.length - GOSTERILECEK_ROL;
  return roller.slice(0, GOSTERILECEK_ROL).join(' ') + (fazla > 0 ? ` …ve **${fazla}** rol daha` : '') || 'Yok';
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Bir üye hakkında bilgi göster.')
    .addUserOption((opt) => opt.setName('user').setDescription('Bakılacak üye').setRequired(false)),
  async execute(interaction) {
    const user = interaction.options.getUser('user') || interaction.user;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);

    const embed = infoEmbed(null)
      .setTitle(user.tag)
      .setThumbnail(user.displayAvatarURL())
      .addFields(
        { name: 'Hesap oluşturma', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:F>` },
        member
          ? { name: 'Sunucuya katılma', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:F>` }
          : { name: 'Sunucuya katılma', value: 'Bu sunucuda değil' },
        { name: 'Roller', value: rolMetni(member) }
      );

    await interaction.reply({ embeds: [embed] });
  },
};
