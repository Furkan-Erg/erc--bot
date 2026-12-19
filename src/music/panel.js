const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { AudioPlayerStatus } = require('@discordjs/voice');
const { baseEmbed } = require('../utils/embeds');
const { videoIdOf } = require('./ytdlp');
const site = require('../web/start');

// Buton id'leri "music:" ile başlıyor; interactionCreate bunlara bakarak paneli tanıyor.
const PREFIX = 'music:';

const PANEL_RENGI = 0x2b2d31;

const LOOP_ETIKETLERI = {
  kapali: 'Döngü kapalı',
  sarki: 'Şarkı tekrarı',
  kuyruk: 'Kuyruk tekrarı',
};

function duraklatilmis(state) {
  const durum = state.player.state.status;
  return durum === AudioPlayerStatus.Paused || durum === AudioPlayerStatus.AutoPaused;
}

// Şu anki çalma konumunu saniye cinsinden hesaplar: son seek'in ofseti + o seek'ten beri geçen süre.
function elapsedSaniye(state) {
  const ofsetMs = state.current?.seekOffsetMs ?? 0;
  const playbackMs = state.player.state?.resource?.playbackDuration ?? 0;
  return Math.floor((ofsetMs + playbackMs) / 1000);
}

function sureMetni(saniye) {
  const dk = Math.floor(saniye / 60);
  const sn = saniye % 60;
  return `${dk}:${String(sn).padStart(2, '0')}`;
}

const CUBUK_UZUNLUGU = 18;

// "1:20 ━━━━━●──────── 3:45". Süresi bilinmeyen yayında yalnız geçen süre yazılır.
function konumMetni(state) {
  const gecen = elapsedSaniye(state);
  const toplam = state.current?.duration;
  if (!Number.isFinite(toplam) || toplam <= 0) return sureMetni(gecen);
  const dolu = Math.round(Math.min(1, gecen / toplam) * (CUBUK_UZUNLUGU - 1));
  return `${sureMetni(gecen)} ${'━'.repeat(dolu)}●${'─'.repeat(CUBUK_UZUNLUGU - 1 - dolu)} ${sureMetni(toplam)}`;
}

function panelEmbed(state) {
  const { current, queue } = state;
  const satirlar = [`\`${konumMetni(state)}\``, '', `Ekleyen: **${current.requestedBy ?? 'bilinmiyor'}**`];
  if (queue.length > 0) satirlar.push(`Sıradaki: **${queue[0].title}**${queue.length > 1 ? ` ve ${queue.length - 1} şarkı daha` : ''}`);

  const embed = baseEmbed(PANEL_RENGI)
    .setTimestamp(null)
    .setAuthor({ name: duraklatilmis(state) ? 'Duraklatıldı' : 'Şimdi çalıyor' })
    .setTitle(current.title.slice(0, 256))
    .setDescription(satirlar.join('\n').slice(0, 4096));

  if (/^https?:\/\//.test(current.url ?? '')) embed.setURL(current.url);
  const videoId = videoIdOf(current.url);
  if (videoId) embed.setImage(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`);
  return embed;
}

function buton(id, etiket, { emoji, acik = false, kapali = false, stil } = {}) {
  const b = new ButtonBuilder()
    .setCustomId(`${PREFIX}${id}`)
    .setLabel(etiket)
    .setStyle(stil ?? (acik ? ButtonStyle.Primary : ButtonStyle.Secondary))
    .setDisabled(kapali);
  return emoji ? b.setEmoji(emoji) : b;
}

const satir = (...butonlar) => new ActionRowBuilder().addComponents(...butonlar);

// Panelden ve !site komutundan siteyi açan düğme. Bağlantı kişiye özel olduğu için basınca yalnız o kişiye gösterilir.
const siteSatiri = () => satir(buton('site', 'Sitede aç', { emoji: '🌐' }));

function panelButtons(state) {
  const durakli = duraklatilmis(state);
  const satirlar = [
    satir(
      buton('seek:-30', '-30 sn'),
      buton('seek:-10', '-10 sn'),
      durakli ? buton('playpause', 'Devam', { emoji: '▶️', stil: ButtonStyle.Success }) : buton('playpause', 'Duraklat', { emoji: '⏸️' }),
      buton('seek:10', '+10 sn'),
      buton('seek:30', '+30 sn')
    ),
    satir(
      buton('skip', 'Atla', { emoji: '⏭️' }),
      buton('stop', 'Durdur', { emoji: '⏹️' }),
      buton('shuffle', 'Karıştır', { emoji: '🔀', kapali: state.queue.length < 2 }),
      buton('loop', LOOP_ETIKETLERI[state.loop], { emoji: '🔁', acik: state.loop !== 'kapali' }),
      buton('autoplay', state.autoplay ? 'Benzerleri: açık' : 'Benzerleri: kapalı', { emoji: '♾️', acik: state.autoplay })
    ),
  ];
  // Panel sitesiz de eksiksiz çalışır; düğme yalnız site açıksa görünür.
  if (site.isOpen()) satirlar.push(siteSatiri());
  return satirlar;
}

// Panel mesajının hem gönderilirken hem düzenlenirken kullandığı gövde.
function build(state) {
  return { embeds: [panelEmbed(state)], components: panelButtons(state) };
}

module.exports = { PREFIX, LOOP_ETIKETLERI, build, siteSatiri, duraklatilmis, elapsedSaniye, sureMetni };
