const { PermissionFlagsBits } = require('discord.js');
const config = require('../config');

function isModerator(interaction) {
  const member = interaction.member;
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ModerateMembers)) return true;
  if (config.modRoleId && member.roles.cache.has(config.modRoleId)) return true;
  return false;
}

// Müziği (panel butonları ve komutlar) sadece botla aynı sesli kanaldakiler yönetebilsin.
function ayniKanaldaMi(interaction) {
  const botKanali = interaction.guild?.members?.me?.voice?.channel;
  const uyeKanali = interaction.member?.voice?.channel;
  if (!botKanali) return true;
  return Boolean(uyeKanali) && uyeKanali.id === botKanali.id;
}

module.exports = { isModerator, ayniKanaldaMi };
