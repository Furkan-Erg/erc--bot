// Panel düğmelerinin beyaz simgeleri. Botun kendi emojileri olarak bir kez yüklenir (sunucunun emoji hakkından yemez);
// yüklenemezse düğmeler Discord'un hazır emojileriyle çalışır.
const path = require('node:path');
const logger = require('../utils/logger');

const YEDEK = { duraklat: '⏸️', devam: '▶️', atla: '⏭️', durdur: '⏹️', dongu: '🔁', benzer: '♾️' };
const yuklenen = {};

/** `uygulama`: client.application */
async function yukle(uygulama) {
  try {
    const mevcut = await uygulama.emojis.fetch();
    for (const ad of Object.keys(YEDEK)) {
      const name = `ercu_${ad}`;
      const emoji =
        mevcut.find((e) => e.name === name) ??
        (await uygulama.emojis.create({ attachment: path.join(__dirname, 'ikonlar', `${ad}.png`), name }));
      yuklenen[ad] = { id: emoji.id, name };
    }
  } catch (err) {
    logger.warn(`Panel simgeleri yüklenemedi, hazır emojiler kullanılacak: ${err.message}`);
  }
}

const ikon = (ad) => yuklenen[ad] ?? YEDEK[ad];

module.exports = { yukle, ikon };
