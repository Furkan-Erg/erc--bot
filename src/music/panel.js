const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, LabelBuilder, MediaGalleryBuilder, ModalBuilder,
  SectionBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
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

const siraAnahtari = (queue, yer) => `${yer}:${videoIdOf(queue[yer].url) ?? ''}`;

// Değer "sıra numarası:video": liste açıkken sıra değişirse yanlış şarkıya dokunulmaz (bkz. musicManager.siradaBul).
function siraMenusu(queue, id, yaziIpucu) {
  return new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}${id}`)
    .setPlaceholder(yaziIpucu)
    .addOptions(
      queue.slice(0, EN_COK_SECENEK).map((t, i) => ({
        label: `${i + 1}. ${t.title}`.slice(0, 100),
        description: `${t.duration ? `${sureMetni(t.duration)}, ` : ''}ekleyen: ${t.requestedBy ?? 'bilinmiyor'}`.slice(0, 100),
        value: siraAnahtari(queue, i),
      }))
    );
}

const EN_COK_KART = 10; // kart başına 3 bileşen; Discord bir mesajda en çok 40 bileşen kabul eder

// "Sırayı düzenle"nin açtığı, yalnız basana görünen kart listesi: ✖ şarkıyı sıradan çıkarır, alttaki düğme
// taşıma penceresini açar. `not` son işlemin sonucudur.
function siraKartlari(queue, not) {
  const ust = ['### Sıradaki şarkılar', not && `-# ${not}`, queue.length === 0 && 'Sıra boş.'];
  const kutu = new ContainerBuilder().addTextDisplayComponents(metin(ust.filter(Boolean).join('\n')));
  queue.slice(0, EN_COK_KART).forEach((t, i) => {
    const sure = t.duration ? ` (${sureMetni(t.duration)})` : '';
    kutu.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(metin(`**${i + 1}. ${duzMetin(t.title, 100)}**${sure}\n-# ekleyen: ${duzMetin(t.requestedBy ?? 'bilinmiyor')}`))
        .setButtonAccessory(buton(`sil:${siraAnahtari(queue, i)}`, null, { emoji: '✖️' }).setStyle(ButtonStyle.Danger))
    );
  });
  if (queue.length > EN_COK_KART) kutu.addTextDisplayComponents(metin(`-# ve ${queue.length - EN_COK_KART} şarkı daha`));
  if (queue.length > 0) kutu.addActionRowComponents(satir(buton('degistir', 'Sırayı değiştir', { emoji: '↕️' })));
  return govde(kutu);
}

const EN_COK_YER = 23; // yer listesi: 23 sıra + "en sona" + "sıradan çıkar" = Discord'un 25 sınırı

// "Sırayı düzenle" düğmesinin açtığı pencere: üstte sıranın kendisi, altında hangi şarkının nereye gideceği.
// Şarkı değeri "sıra numarası:video" olduğu için pencere açıkken sıra değişse de doğru şarkı taşınır.
function duzenlePenceresi(queue) {
  const gorunen = queue.slice(0, EN_COK_SECENEK);
  // Ad 100 harfte kesilir: 25 satır Discord'un 4000 harflik yazı sınırına sığar.
  const liste = gorunen.map((t, i) => `${i + 1}. ${duzMetin(t.title.slice(0, 100))}${t.duration ? ` (${sureMetni(t.duration)})` : ''}`);
  if (queue.length > gorunen.length) liste.push(`-# ve ${queue.length - gorunen.length} şarkı daha`);
  const yerler = queue.slice(0, EN_COK_YER).map((_, i) => ({ label: `${i + 1}. sıra`, value: String(i) }));
  yerler[0].label += ' (en baş)';
  if (queue.length > EN_COK_YER) yerler.push({ label: `${queue.length}. sıra`, value: String(queue.length - 1) });
  yerler.at(-1).label += ' (en son)';
  yerler.push({ label: 'Sıradan çıkar', value: 'cikar', emoji: '🗑️' });
  return new ModalBuilder()
    .setCustomId(`${PREFIX}sirala`)
    .setTitle('Sırayı düzenle')
    .addTextDisplayComponents(metin(liste.join('\n')))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Hangi şarkı?')
        .setStringSelectMenuComponent(siraMenusu(queue, 'sarki', 'Şarkıyı seç').setCustomId('sarki')),
      new LabelBuilder()
        .setLabel('Nereye?')
        .setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('yer').setPlaceholder('Yeni sırasını seç').addOptions(yerler))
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
  if (queue.length > 0) {
    kutu.addActionRowComponents(
      satir(siraMenusu(queue, 'sira', 'Sıradan bir şarkıya geç')),
      satir(buton('duzenle', 'Sırayı düzenle', { emoji: '↕️' }))
    );
  }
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

module.exports = { PREFIX, LOOP_ETIKETLERI, build, siteSatiri, konumPenceresi, siraKartlari, duzenlePenceresi, konumCoz, duraklatilmis, elapsedSaniye, sureMetni };
