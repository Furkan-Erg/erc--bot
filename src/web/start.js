// Siteyi botun içinde açar. WEB_URL yazılmadıysa hiçbir şey yapmaz, bot eskisi gibi çalışır.
const config = require('../config');
const logger = require('../utils/logger');

let auth = null; // site açıkken dolu

/** Site açık mı? Paneldeki "Sitede aç" düğmesi buna göre görünür. */
const isOpen = () => auth !== null;
/** Üyeye özel, tek kullanımlık site bağlantısı. Site kapalıysa ya da kişi sitenin sunucusunda değilse null. */
const linkFor = (userId) => auth?.createLink(userId) ?? null;

async function start(client) {
  const { guildId, prefix, token, webUrl, webPort } = config;
  if (!webUrl) return null;
  const { cache } = client.guilds;
  const guild = guildId ? cache.get(guildId) : cache.size === 1 && cache.first();
  if (!guild) {
    logger.warn('Site açılmadı: GUILD_ID, botun bulunduğu bir sunucu olmalı.');
    return null;
  }
  // Üye listesi bir kez çekilir, sonrasını discord.js olaylarla güncel tutar.
  await guild.members.fetch();

  const { createAuth } = require('./auth');
  const { createBotPlayer } = require('./botPlayer');
  const { createSearch } = require('./search');
  const { createWebServer } = require('./server');
  const { createSite } = require('./site');
  const login = createAuth({ secret: token, baseUrl: webUrl, findMember: (id) => guild.members.cache.get(id)?.user });
  const server = createWebServer({
    player: createBotPlayer(guild),
    site: createSite({ commands: client.commands, guild, getUsers: () => guild.members.cache.map((m) => m.user) }),
    getUser: login.getUser,
    search: createSearch(),
    auth: login,
    prefix,
  });
  server.on('error', (err) => logger.error('Site sunucusu hatası', err)); // port dolu olsa da bot çalışmaya devam eder
  // Kendi bilgisayarında denerken ağdaki diğer cihazlara açılmasın.
  const host = new URL(webUrl).hostname === 'localhost' ? '127.0.0.1' : undefined;
  server.listen(webPort, host, () => {
    auth = login;
    logger.info(`Site açıldı: ${webUrl} (port ${webPort})`);
  });
  return server;
}

module.exports = { start, isOpen, linkFor };
