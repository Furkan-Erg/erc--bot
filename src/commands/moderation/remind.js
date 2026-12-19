const { SlashCommandBuilder } = require('discord.js');
const remindersRepo = require('../../database/repositories/remindersRepo');
const { successEmbed, errorEmbed } = require('../../utils/embeds');

const SN = 1000;
const DK = 60 * SN;
const SAAT = 60 * DK;
const GUN = 24 * SAAT;
const UNIT_MS = {
  s: SN, sn: SN, sec: SN, saniye: SN,
  m: DK, dk: DK, min: DK, dakika: DK,
  h: SAAT, sa: SAAT, saat: SAAT,
  d: GUN, g: GUN, gün: GUN, gun: GUN,
};

// Tamamı "sayı + birim" çiftlerinden oluşmayan süre reddedilir: "10dk" eskiden "10d" sanılıp 10 gün oluyordu.
function parseDuration(input) {
  const metin = input.toLowerCase();
  if (!/^(\s*\d+\s*[a-zü]+)+\s*$/.test(metin)) return null;

  let totalMs = 0;
  for (const [, sayi, birim] of metin.matchAll(/(\d+)\s*([a-zü]+)/g)) {
    if (!Object.hasOwn(UNIT_MS, birim)) return null;
    totalMs += Number(sayi) * UNIT_MS[birim];
  }
  return totalMs;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('remind')
    .setDescription('Bir hatırlatıcı kur.')
    .addStringOption((opt) =>
      opt.setName('duration').setDescription('örn. 10dk, 1saat30dk, 2gün').setRequired(true)
    )
    .addStringOption((opt) => opt.setName('message').setDescription('Ne hakkında hatırlatılacaksın').setRequired(true)),
  async execute(interaction) {
    const durationInput = interaction.options.getString('duration', true);
    const message = interaction.options.getString('message', true);

    const durationMs = parseDuration(durationInput);
    if (!durationMs || durationMs <= 0) {
      await interaction.reply({
        embeds: [errorEmbed('Geçersiz süre. `10dk`, `1saat30dk` ya da `2gün` gibi bir format kullan.')],
        ephemeral: true,
      });
      return;
    }

    const remindAt = Date.now() + durationMs;
    remindersRepo.createReminder(interaction.user.id, interaction.channelId, message, remindAt);

    await interaction.reply({
      embeds: [successEmbed(`⏰ Tamamdır, <t:${Math.floor(remindAt / 1000)}:R> hatırlatacağım.`)],
    });
  },
};
