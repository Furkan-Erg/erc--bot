const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, LabelBuilder, MediaGalleryBuilder, ModalBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { AudioPlayerStatus } = require('@discordjs/voice');
const { duzMetin, govde, metin } = require('./kutu');
const { ikon } = require('./ikonlar');
const { videoIdOf } = require('./ytdlp');
const site = require('../web/start');

// Buton id'leri "music:" ile başlıyor; interactionCreate bunlara bakarak paneli tanıyor.
const PREFIX = 'music:';

const EN_COK_SECENEK = 25; // Discord'un liste sınırı

const LOOP_ETIKETLERI = {
  kapali: 'Döngü',
  sarki: 'Şarkı tekrarı',
  kuyruk: 'Sıra tekrarı',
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

const ikiHane = (n) => String(n).padStart(2, '0');

function sureMetni(saniye) {
  const dk = Math.floor(saniye / 60);
  const sn = ikiHane(saniye % 60);
  return dk < 60 ? `${dk}:${sn}` : `${Math.floor(dk / 60)}:${ikiHane(dk % 60)}:${sn}`;
}

// "2:30", "2.30", "1:02:30" ya da saniye olarak "90". Anlaşılmazsa null.
function konumCoz(yazi) {
  const temiz = yazi.trim().replace(/\./g, ':');
  if (!/^\d{1,5}$|^\d{1,3}(:[0-5]?\d){1,2}$/.test(temiz)) return null;
  return temiz.split(':').reduce((toplam, parca) => toplam * 60 + Number(parca), 0);
}

// "1:20 ━━●─── 3:45". Duraklat, çubuk ve atla birlikte kapak resmi kadar (320 piksel) yer kaplar; süre yazısı
// uzadıkça çizgi kısalır ki satır taşmasın.
// Süresi bilinmeyen yayında yalnız geçen süre yazılır.
function konumMetni(state) {
  const gecen = elapsedSaniye(state);
  const toplam = state.current?.duration;
  if (!Number.isFinite(toplam) || toplam <= 0) return sureMetni(gecen);
  const [bas, son] = [sureMetni(gecen), sureMetni(toplam)];
  const uzunluk = 19 - Math.ceil((bas.length + son.length) * 0.65);
  const dolu = Math.round(Math.min(1, gecen / toplam) * (uzunluk - 1));
  return `${bas} ${'━'.repeat(dolu)}●${'─'.repeat(uzunluk - 1 - dolu)} ${son}`;
}

function bilgiMetni(state) {
  const { current, queue } = state;
  const ad = duzMetin(current.title);
  const baslik = /^https?:\/\//.test(current.url ?? '') ? `[${ad}](${current.url})` : ad;
  const sira = queue.length > 0 ? `Sırada ${queue.length} şarkı var.` : 'Sıra boş.';
  const satirlar = [`### ${baslik}`, `-# ${duraklatilmis(state) ? 'Duraklatıldı. ' : ''}Ekleyen: ${duzMetin(current.requestedBy ?? 'bilinmiyor')}. ${sira}`];
  if (current.sarmaNotu) satirlar.push(`-# ${current.sarmaNotu}`);
  return satirlar.join('\n');
}

function buton(id, etiket, { emoji, acik = false } = {}) {
  const b = new ButtonBuilder().setCustomId(`${PREFIX}${id}`).setStyle(acik ? ButtonStyle.Primary : ButtonStyle.Secondary);
  if (etiket) b.setLabel(etiket);
  return emoji ? b.setEmoji(emoji) : b;
}

const satir = (...parcalar) => new ActionRowBuilder().addComponents(...parcalar);

// Panelden ve !site komutundan siteyi açan düğme. Bağlantı kişiye özel olduğu için basınca yalnız o kişiye gösterilir.
const siteButonu = () => buton('site', 'Sitede aç', { emoji: '🌐' });
const siteSatiri = () => satir(siteButonu());

// Değer "sıra numarası:video": liste açıkken sıra değişirse yanlış şarkıya geçilmez (bkz. musicManager.siradanGec).
function siraMenusu(queue) {
  return new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}sira`)
    .setPlaceholder('Sıradan bir şarkıya geç')
    .addOptions(
      queue.slice(0, EN_COK_SECENEK).map((t, i) => ({
        label: `${i + 1}. ${t.title}`.slice(0, 100),
        description: `${t.duration ? `${sureMetni(t.duration)}, ` : ''}ekleyen: ${t.requestedBy ?? 'bilinmiyor'}`.slice(0, 100),
        value: `${i}:${videoIdOf(t.url) ?? ''}`,
      }))
    );
}

// Panel mesajının hem gönderilirken hem düzenlenirken kullandığı gövde.
function build(state) {
  const { current, queue, loop, autoplay } = state;
  const kutu = new ContainerBuilder();
  const videoId = videoIdOf(current.url);
  if (videoId) {
    kutu.addMediaGalleryComponents(new MediaGalleryBuilder().addItems({ media: { url: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` } }));
  }
  const altSatir = [
    buton('autoplay', 'Benzerleri', { emoji: ikon('benzer'), acik: autoplay }),
    buton('loop', LOOP_ETIKETLERI[loop], { emoji: ikon('dongu'), acik: loop !== 'kapali' }),
    buton('stop', 'Durdur', { emoji: ikon('durdur') }),
  ];
  // Panel sitesiz de eksiksiz çalışır; düğme yalnız site açıksa görünür.
  if (site.isOpen()) altSatir.push(siteButonu());
  kutu.addTextDisplayComponents(metin(bilgiMetni(state))).addActionRowComponents(
    satir(
      buton('playpause', null, { emoji: ikon(duraklatilmis(state) ? 'devam' : 'duraklat') }),
      buton('konum', konumMetni(state)),
      buton('skip', null, { emoji: ikon('atla') })
    ),
    satir(...altSatir)
  );
  if (queue.length > 0) kutu.addActionRowComponents(satir(siraMenusu(queue)));
  return govde(kutu);
}

// Çubuğa basınca açılan pencere. Şarkının kimliği taşınır ki pencere açıkken şarkı değişirse yenisi sarılmasın.
function konumPenceresi(state) {
  const { url, duration } = state.current;
  return new ModalBuilder()
    .setCustomId(`${PREFIX}konum:${videoIdOf(url) ?? ''}`)
    .setTitle('Şarkının neresine gidelim?')
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Dakika')
        .setDescription(`${duration ? `Şarkı ${sureMetni(duration)} sürüyor. ` : ''}Kanaldaki herkes oradan dinler.`)
        .setTextInputComponent(new TextInputBuilder().setCustomId('an').setStyle(TextInputStyle.Short).setPlaceholder('2:30').setMaxLength(9))
    );
}

module.exports = { PREFIX, LOOP_ETIKETLERI, build, siteSatiri, konumPenceresi, konumCoz, duraklatilmis, elapsedSaniye, sureMetni };
