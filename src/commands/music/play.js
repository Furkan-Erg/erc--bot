const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getInfo, getPlaylist, kisaHata, MAX_PLAYLIST } = require('../../music/ytdlp');
const { duzMetin, notKutusu } = require('../../music/kutu');
const { enYakinKutusu, sarkiAra, secimBekle } = require('../../music/sarkiSec');
const config = require('../../config');
const { errorEmbed } = require('../../utils/embeds');
const musicManager = require('../../music/musicManager');
const logger = require('../../utils/logger');

const SECIM_SN = 15;

function isYoutubeUrl(str) {
  return /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(str);
}

// Sadece açık playlist linkleri listeye çevrilir; içinde list= olan izleme linkleri tek şarkı sayılır.
function isPlaylistUrl(str) {
  return /^(https?:\/\/)?(www\.|m\.|music\.)?youtube\.com\/playlist\?/i.test(str);
}

// Bağlantıdaki şarkı ya da liste. Adla arama sarkiSec.js'tedir.
async function resolveTracks(url) {
  return isPlaylistUrl(url) ? getPlaylist(url) : [await getInfo(url)];
}

function hataMetni(err) {
  const mesaj = String(err?.message);
  // Bot doğrulamasında "başka bir şey dene" yanıltıcı: hiçbir şarkı çekilemez, sebebi söylenir.
  if (/Sign in to confirm you.?re not a bot/i.test(mesaj)) return `Şarkıyı çekemedim: ${kisaHata(err)}.`;
  // Zaman aşımı "bulunamadı" demek değil: YouTube/yt-dlp o an cevap vermedi, tekrar denemek yeterli olabilir.
  if (/cevap vermedi|timed out|timeout|ETIMEDOUT|ECONNRESET|killed/i.test(mesaj)) {
    return 'YouTube şu an cevap vermedi, birkaç saniye sonra tekrar dene.';
  }
  return 'Şarkıyı bulamadım ya da çekemedim, başka bir şey dene.';
}

// Bu kanala şarkı eklenemiyorsa nedenini, eklenebiliyorsa null döndürür. Site de (web/botPlayer.js) bunu kullanır.
function sesEngeli(guild, voiceChannel) {
  if (!voiceChannel) return 'Kanalda yoksun ki dayı, önce bir sesli kanala gir.';

  // İzin eksikse bağlantı sessizce takılıyor; sebebi baştan söylemek daha net.
  const izinler = voiceChannel.permissionsFor(guild.members.me);
  const eksikler = [
    [PermissionFlagsBits.ViewChannel, 'Kanalı Görüntüle'],
    [PermissionFlagsBits.Connect, 'Bağlan'],
    [PermissionFlagsBits.Speak, 'Konuş'],
  ]
    .filter(([bayrak]) => !izinler?.has(bayrak))
    .map(([, ad]) => ad);
  if (eksikler.length > 0) {
    logger.warn(`Ses izni eksik (#${voiceChannel.name}, sunucu: ${guild.name}): ${eksikler.join(', ')}`);
    return `**${voiceChannel.name}** kanalında şu iznim yok: **${eksikler.join(', ')}**`;
  }

  // Kanal dolu olsa bile "Üyeleri Taşı" izni olan bot girebilir.
  if (voiceChannel.userLimit > 0 && voiceChannel.members.size >= voiceChannel.userLimit && !izinler.has(PermissionFlagsBits.MoveMembers)) {
    logger.warn(`Ses kanalı dolu (#${voiceChannel.name}, sunucu: ${guild.name})`);
    return `**${voiceChannel.name}** dolu, içeri giremiyorum.`;
  }

  // Bot başka bir sesli kanaldaysa istek o kanala eklenip kullanıcı hiçbir şey duymuyordu ("Sıraya attım" der).
  const mevcut = musicManager.getState(guild.id);
  if (mevcut && mevcut.voiceChannel.id !== voiceChannel.id && (mevcut.current || mevcut.queue.length > 0)) {
    return `Bot şu an **${mevcut.voiceChannel.name}** kanalında çalıyor. Oraya gir ya da oradakiler \`${config.prefix}stop\` ile durdurunca tekrar iste.`;
  }
  return null;
}

/** Şarkıları sıraya ekler. `metin` kişiye gösterilecek sonuç, `hata` eklenemediyse true. */
function sirayaEkle({ guild, voiceChannel, channel, user }, sarkilar) {
  // Kişi şarkı seçerken kanaldan çıkmış ya da bot başka kanala geçmiş olabilir.
  const engel = sesEngeli(guild, voiceChannel);
  if (engel) return { hata: true, metin: engel };

  let hemenBasladi;
  try {
    const tracks = sarkilar.map(({ url, title, duration }) => ({ url, title, duration, requestedBy: user.tag }));
    hemenBasladi = musicManager.enqueueMany(guild, voiceChannel, channel, tracks);
  } catch (err) {
    // Sesli kanala bağlanma hatası (izin, bölge, kapasite) buradan görünür olsun.
    logger.error(`Sesli kanala bağlanılamadı (#${voiceChannel.name}, sunucu: ${guild.name})`, err);
    return { hata: true, metin: 'Sesli kanala bağlanamadım. İznim var mı bir bak.' };
  }

  const ad = duzMetin(sarkilar[0].title);
  if (sarkilar.length > 1) return { metin: `📃 Playlistten **${sarkilar.length}** şarkı sıraya eklendi. İlki: **${ad}**` };
  // Ses bağlantısı kurulup şarkı indirilmeden "çalıyor" demek yanıltıcıydı (bağlantı sorunlu olunca
  // kullanıcı çalıyor sanıp bekliyordu). Çalmaya başlayınca müzik paneli ayrıca gönderiliyor.
  return {
    metin: hemenBasladi
      ? `🎶 Hazırlanıyor: **${ad}**\nSes kanalına bağlanıp şarkı indirilince çalmaya başlayacak.`
      : `➕ Sıraya attım kanka, biraz bekle: **${ad}**`,
  };
}

module.exports = {
  sesEngeli,
  sirayaEkle,
  resolveTracks,
  isYoutubeUrl,
  hataMetni,
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription(`YouTube'dan şarkı çal. Şarkı adı, video linki ya da playlist linki (en fazla ${MAX_PLAYLIST} şarkı) verebilirsin.`)
    .addStringOption((opt) => opt.setName('sarki').setDescription('Şarkı adı, YouTube linki veya playlist linki').setRequired(true)),
  async execute(interaction) {
    const { guild, channel, user } = interaction;
    const engel = sesEngeli(guild, interaction.member?.voice?.channel);
    if (engel) {
      await interaction.reply({ embeds: [errorEmbed(engel)], ephemeral: true });
      return;
    }

    const query = interaction.options.getString('sarki', true);
    await interaction.deferReply();
    logger.info(`!play — sunucu: ${guild?.name}, kullanıcı: ${user.tag}, sorgu: "${query}"`);

    let sarkilar;
    const cozumlemeBas = Date.now();
    try {
      sarkilar = await (isYoutubeUrl(query) ? resolveTracks(query) : sarkiAra(query));
      logger.info(`!play çözümleme ${Date.now() - cozumlemeBas} ms (sorgu: "${query}")`);
    } catch (err) {
      // Hata yutulunca "çekemedim" mesajının sebebi loglarda görünmüyordu.
      logger.error(`Şarkı çözümlenemedi (sorgu: "${query}")`, err);
      await interaction.editReply({ embeds: [errorEmbed(hataMetni(err))] });
      return;
    }
    if (sarkilar.length === 0) {
      await interaction.editReply({ embeds: [errorEmbed('Bu aramaya bir şey bulamadım.')] });
      return;
    }

    // Bağlantı verildiyse ne istendiği belli, sorulmaz. Adla aramada seçim yapılmazsa ilk sonuç çalar.
    if (!isYoutubeUrl(query)) {
      const secim = await secimBekle(await interaction.editReply(enYakinKutusu(sarkilar, SECIM_SN)), user.id, SECIM_SN);
      if (secim === 'vazgec') {
        await interaction.editReply(notKutusu('Vazgeçildi.')).catch(() => {}); // mesaj silinmiş olabilir
        return;
      }
      sarkilar = [sarkilar[secim === 'sure' ? 0 : secim]];
    }

    // Seçim beklerken kişi başka kanala geçmiş olabilir; güncel kanalı okunur.
    const sonuc = sirayaEkle({ guild, voiceChannel: interaction.member?.voice?.channel, channel, user }, sarkilar);
    await interaction.editReply(notKutusu(sonuc.metin));
  },
};
