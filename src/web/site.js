const economyRepo = require('../database/repositories/economyRepo');
const inventoryRepo = require('../database/repositories/inventoryRepo');
const levelsRepo = require('../database/repositories/levelsRepo');
const inflation = require('../utils/inflation');
const logger = require('../utils/logger');
const { levelInfo } = require('../utils/levels');
const { COLORS } = require('../utils/embeds');
const { buildOptions, OPTION_TYPE } = require('../utils/commandOptionsAdapter');
const { URUNLER } = require('../content/dukkan');
const { BURCLAR } = require('../content/burclar');
const { SYMBOLS, getMultiplier } = require('../commands/games/slots');
const { KATEGORILER, formatUsage } = require('../commands/utility/help');

// Siteden çalıştırılabilen komutlar: tek yanıt veren, Discord butonu ya da ses kanalı istemeyenler.
const RUNNABLE = new Set([
  'daily', 'work', 'satinal', 'gonder', 'soygun', 'slots',
  'fal', 'burc', 'atasozu', 'sallama', 'ship', 'sok', 'dolmus', 'eksi',
]);
const MAX_TEXT = 200;
const TONES = Object.fromEntries(Object.entries(COLORS).map(([tone, color]) => [color, tone]));
// messageCreate.js'teki gibi: bu iki kalıp kullanıcıya gösterilmek için yazılmış hatalardır.
const isUserError = (err) => /^(Eksik|Bir kullanıcı)/.test(err?.message ?? '');

function readOptions(optionsMeta, input, findUser) {
  const values = {};
  for (const opt of optionsMeta) {
    const raw = input?.[opt.name];
    if (raw === undefined || raw === null || raw === '') continue;
    if (opt.type === OPTION_TYPE.USER) {
      values[opt.name] = findUser(String(raw));
    } else if (opt.type === OPTION_TYPE.INTEGER) {
      const n = Number(raw);
      if (!Number.isSafeInteger(n) || n < (opt.min_value ?? -Infinity)) {
        throw new Error(`Eksik veya geçersiz parametre: **${opt.name}** (tam sayı, en az ${opt.min_value ?? 0} olmalı)`);
      }
      values[opt.name] = n;
    } else {
      values[opt.name] = String(raw).trim().slice(0, MAX_TEXT);
    }
  }
  return values;
}

/**
 * Sitenin müzik dışındaki verisi ve işlemleri. Kurallar burada tekrar yazılmaz: işlemler botun kendi komutlarıdır.
 * `commands`: komut koleksiyonu, `guild`: { id, name }, `getUsers()`: sunucu üyeleri ({ id, username, tag, bot }).
 */
function createSite({ commands, guild, getUsers, demo = false }) {
  const findUser = (id) => getUsers().find((u) => u.id === id);
  const nameOf = (id) => findUser(id)?.username ?? 'Ayrılmış üye';

  function toResult(payload) {
    const embed = payload?.embeds?.[0]?.toJSON();
    const clean = (text) => text?.replace(/<@!?(\d+)>/g, (_, id) => `**${nameOf(id)}**`);
    return { tone: TONES[embed?.color] ?? 'info', title: embed?.title, text: clean(embed?.description) ?? '', footer: embed?.footer?.text };
  }

  function overview(user) {
    const balance = economyRepo.getBalance(guild.id, user.id);
    const owned = Object.fromEntries(inventoryRepo.getItems(guild.id, user.id).map((i) => [i.item_id, i.quantity]));
    const xp = levelsRepo.getXp(guild.id, user.id);
    return {
      demo,
      guild: guild.name,
      me: { id: user.id, name: user.username, balance, xp, rank: levelsRepo.getRank(guild.id, user.id), ...levelInfo(xp) },
      members: getUsers().filter((u) => !u.bot && u.id !== user.id).map((u) => ({ id: u.id, name: u.username })),
      rich: economyRepo.getTopBalances(guild.id, 10).map((r) => ({ id: r.user_id, name: nameOf(r.user_id), balance: r.balance })),
      active: levelsRepo.getTop(guild.id, 10).map((r) => ({ id: r.user_id, name: nameOf(r.user_id), xp: r.xp, ...levelInfo(r.xp) })),
      inflation: {
        threshold: inflation.THRESHOLD,
        minRate: inflation.MIN_RATE,
        maxRate: inflation.MAX_RATE,
        lastRate: inflation.lastRate(),
        nextRunAt: inflation.nextRunAt(),
        maxLoss: inflation.estimateMaxLoss(guild.id, user.id, balance),
      },
      shop: URUNLER.map((u) => ({ id: u.id, name: u.ad, description: u.aciklama, price: u.fiyat, owned: owned[u.id] ?? 0 })),
      zodiac: BURCLAR,
      slots: SYMBOLS.map(({ emoji }) => ({ emoji, multiplier: getMultiplier([emoji, emoji, emoji]) })),
      commands: KATEGORILER.map(({ klasor, baslik }) => ({
        title: baslik.replace(/^\S+\s/, ''), // baştaki emoji
        items: [...commands.values()]
          .filter((c) => c.category === klasor)
          .map((c) => ({ usage: formatUsage(c), description: c.data.description }))
          .sort((a, b) => a.usage.localeCompare(b.usage, 'tr')),
      })),
    };
  }

  // Komutu Discord'daymış gibi çalıştırır, yanıtını sitenin gösterebileceği biçimde döndürür.
  async function run(user, name, input) {
    const command = RUNNABLE.has(name) && commands.get(name);
    if (!command) return null;

    let payload;
    const reply = async (p) => (payload = p);
    try {
      const values = readOptions(command.data.toJSON().options ?? [], input, findUser);
      await command.execute({
        user, guild, guildId: guild.id, options: buildOptions(values),
        reply, editReply: reply, followUp: reply, deferReply: async () => {},
      });
      return toResult(payload);
    } catch (err) {
      if (!isUserError(err)) logger.error(`Siteden çalıştırılan komut başarısız: ${name}`, err);
      return { tone: 'error', text: isUserError(err) ? err.message : 'Bir şeyler ters gitti, tekrar dene.' };
    }
  }

  return { overview, run };
}

module.exports = { createSite };
