const config = require('../config');
const logger = require('../utils/logger');
const economyRepo = require('../database/repositories/economyRepo');
const remindersRepo = require('../database/repositories/remindersRepo');
const inflation = require('../utils/inflation');

const REMINDER_POLL_INTERVAL_MS = 30_000;
const INFLATION_CHECK_INTERVAL_MS = 10 * 60_000;

const DISCORD_MESAJ_SINIRI = /[\s\S]{1,2000}/g;
// Tekrar denemenin işe yaramayacağı yanıtlar: geçersiz istek, izin yok, kanal silinmiş.
const KALICI_HATALAR = [400, 403, 404];

async function sendReminder(client, reminder) {
  try {
    const channel = await client.channels.fetch(reminder.channel_id);
    if (channel?.isTextBased()) {
      const metin = `⏰ <@${reminder.user_id}> hatırlatma: ${reminder.message}`;
      for (const parca of metin.match(DISCORD_MESAJ_SINIRI)) await channel.send(parca);
    }
  } catch (err) {
    logger.error('Failed to deliver reminder', reminder.id, err);
    // Geçici hatada (ağ, Discord arızası) kayıt durur, sonraki yoklamada yeniden denenir.
    if (!KALICI_HATALAR.includes(err?.status)) return;
  }
  remindersRepo.deleteReminder(reminder.id);
}

function startReminderPolling(client) {
  let suruyor = false;
  setInterval(async () => {
    // Kayıt gönderildikten sonra silindiği için, yavaş bir tur bitmeden yenisi başlarsa aynı hatırlatma iki kez giderdi.
    if (suruyor) return;
    suruyor = true;
    try {
      for (const reminder of remindersRepo.getDueReminders()) await sendReminder(client, reminder);
    } finally {
      suruyor = false;
    }
  }, REMINDER_POLL_INTERVAL_MS);
}

function startInflationScheduler() {
  const kontrol = () => {
    try {
      const sonuc = inflation.runIfDue();
      if (sonuc) {
        logger.info(`Enflasyon uygulandı: %${(sonuc.rate * 100).toFixed(1)}, etkilenen hesap: ${sonuc.affected}`);
      }
    } catch (err) {
      logger.error('Enflasyon uygulanamadı', err);
    }
  };
  kontrol();
  setInterval(kontrol, INFLATION_CHECK_INTERVAL_MS);
}

function yarimKalanBahisleriIadeEt() {
  try {
    const adet = economyRepo.refundOpenBets();
    if (adet > 0) logger.info(`Yeniden başlatmada yarım kalan ${adet} blackjack bahsi iade edildi.`);
  } catch (err) {
    logger.error('Yarım kalan bahisler iade edilemedi', err);
  }
}

module.exports = {
  name: 'ready',
  once: true,
  execute(client) {
    logger.info(`Logged in as ${client.user.tag}`);
    // Botun hangi sunucularda olduğunu görmek, "şu sunucuda çalışmıyor" tipi sorunları hızlı ayıklamayı sağlıyor.
    const sunucular = client.guilds.cache.map((g) => `${g.name} (${g.id})`);
    logger.info(`Bulunduğu sunucular (${sunucular.length}): ${sunucular.join(', ') || 'yok'}`);
    client.user.setActivity(`${config.prefix}help`);
    // Ses takılmalarını görebilmek için ana thread duraksamaları (eşik aşılınca) log'a yazılır.
    require('../utils/gecikmeIzle').baslat();
    require('../music/ikonlar').yukle(client.application);
    yarimKalanBahisleriIadeEt();
    startReminderPolling(client);
    startInflationScheduler();
    require('../web/start').start(client).catch((err) => logger.error('Site açılamadı', err));
  },
};
