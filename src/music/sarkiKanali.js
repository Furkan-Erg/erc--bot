// Şarkı arama kanalı: adı "şarkı-ara" olan yazı kanalına yazılan her şey aramadır, `!play` yazmak gerekmez.
// Açmak için bu adla bir kanal oluşturmak yeter. Aramalar silinir, kanalda yalnız müzik paneli kalır
// (bota "Mesajları Yönet" izni gerekir). Önekli komutlar bu kanalda da eskisi gibi çalışır.
const logger = require('../utils/logger');
const { duzMetin, notKutusu } = require('./kutu');
const { listeKutusu, sarkiAra, secimBekle } = require('./sarkiSec');
const { hataMetni, isYoutubeUrl, resolveTracks, sesEngeli, sirayaEkle } = require('../commands/music/play');

const KANAL_ADLARI = ['şarkı-ara', 'sarki-ara'];
const SECIM_SN = 30;
const NOT_SURESI_MS = 8000;
const EN_UZUN_SORGU = 200;

const sarkiKanaliMi = (kanal) => KANAL_ADLARI.includes(kanal?.name?.normalize('NFC'));

async function sarkiSor(cevap, sorgu, user) {
  if (isYoutubeUrl(sorgu)) return resolveTracks(sorgu);
  const sonuclar = await sarkiAra(sorgu);
  if (sonuclar.length === 0) return [];
  await cevap.edit(listeKutusu(sorgu, sonuclar, user.username, SECIM_SN));
  const secim = await secimBekle(cevap, user.id, SECIM_SN);
  return Number.isInteger(secim) ? [sonuclar[secim]] : null;
}

async function isle(message) {
  const sorgu = message.content.trim().slice(0, EN_UZUN_SORGU);
  if (!sorgu) return; // yalnız resim ya da dosya
  const { author: user, channel, guild, member } = message;
  let cevap;
  const bitir = async (yazi) => {
    await cevap.edit(notKutusu(yazi)).catch(() => {});
    setTimeout(() => cevap.delete().catch(() => {}), NOT_SURESI_MS).unref();
  };

  try {
    message.delete().catch((err) => logger.warn(`Şarkı kanalındaki mesaj silinemedi: ${err.message}`));
    cevap = await channel.send(notKutusu(`Aranıyor: ${duzMetin(sorgu)}`));
    const engel = sesEngeli(guild, member?.voice?.channel);
    if (engel) return await bitir(engel);
    const sarkilar = await sarkiSor(cevap, sorgu, user);
    if (sarkilar === null) return await cevap.delete().catch(() => {}); // vazgeçti ya da süre doldu
    if (sarkilar.length === 0) return await bitir('Bu aramaya bir şey bulamadım.');
    return await bitir(sirayaEkle({ guild, voiceChannel: member.voice.channel, channel, user }, sarkilar).metin);
  } catch (err) {
    logger.error(`Şarkı kanalındaki arama başarısız (sorgu: "${sorgu}")`, err);
    return cevap && bitir(hataMetni(err));
  }
}

module.exports = { sarkiKanaliMi, isle };
