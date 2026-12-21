process.env.FFMPEG_PATH = process.env.FFMPEG_PATH || require('ffmpeg-static');

const EventEmitter = require('node:events');
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  demuxProbe,
  StreamType,
} = require('@discordjs/voice');
const { PermissionFlagsBits, Routes } = require('discord.js');
const ytdlp = require('./ytdlp');
const panel = require('./panel');
const kalite = require('./kalite');
const paketOnbellegi = require('./paketOnbellegi');
const logger = require('../utils/logger');

const LOOP_MODLARI = ['kapali', 'sarki', 'kuyruk'];
const BOS_KANAL_BEKLEME_MS = 30_000;
// Sıra bitince bot hemen çıkmaz: her yeni istek yeni bir ses bağlantısı (el sıkışma) demek ve el sıkışma bazen
// takılıyor. Kısa süre kalmak art arda isteklerde bağlantıyı yeniden kurmayı önler. Kanalda kimse kalmazsa
// bot yine 30 sn sonra çıkar (BOS_KANAL_BEKLEME_MS).
const SIRA_BITTI_BEKLEME_MS = Number(process.env.SIRA_BITTI_BEKLEME_MS) || 120_000;
// Otomatik oynatma aynı şarkıları döndürmesin diye son çalınanlar hatırlanıyor.
const CALINAN_HAFIZA = 200;
// Mix listelerinde ara sıra 1 saatlik derlemeler çıkıyor; otomatik oynatmada onlar atlanıyor.
const OTOMATIK_MAX_SURE_SN = 15 * 60;
const OTOMATIK_EKLEYEN = '♾️ Otomatik oynatma';

// yt-dlp takılırsa oynatıcı sonsuza kadar sessiz beklerdi; ilk veri bu sürede gelmezse şarkı hatalı sayılır.
// Yavaş/yoğun sunucuda yt-dlp'nin imza çözümü bile 10-20 sn sürebildiği için süre cömert tutuluyor.
const ILK_VERI_BEKLEME_MS = Number(process.env.ILK_VERI_BEKLEME_MS) || 45_000;
// İlk veri gelmezse (yt-dlp takıldı, anlık YouTube reddi) akış bu kadar kez denenir.
const AKIS_DENEME = 2;
// YouTube doğrulama isteyince yapılan yeniden denemelerin arası: hemen sorulursa cevap büyük ihtimalle aynı olur.
const YENIDEN_DENEME_ARASI_MS = Number(process.env.YENIDEN_DENEME_ARASI_MS) || 3_000;
const bekle = (ms) => new Promise((coz) => setTimeout(coz, ms));

// Akışın ilk baytlarına bakıp türünü (WebM/Ogg Opus ya da başka) tespit eder; zaman aşımı korumalı.
function akisiTani(stream) {
  let zamanlayici;
  const zamanAsimi = new Promise((_, reddet) => {
    zamanlayici = setTimeout(() => reddet(new Error('akış zamanında veri vermedi')), ILK_VERI_BEKLEME_MS);
  });
  return Promise.race([demuxProbe(stream), zamanAsimi]).finally(() => clearTimeout(zamanlayici));
}

const guildStates = new Map();
// Site (web/botPlayer.js) ekranını buradan tazeler: çalan, sıra, duraklatma, döngü ya da konum değişince sunucu kimliğiyle yayınlanır.
const olaylar = new EventEmitter();
const bildir = (guildId) => olaylar.emit('degisti', guildId);

function getState(guildId) {
  return guildStates.get(guildId);
}

// @discordjs/voice içindeki ağ aşamaları (NetworkingStatusCode dışa aktarılmadığı için elle eşleniyor).
const AG_ASAMALARI = ['ws-aciliyor', 'kimlik-dogrulama', 'udp-el-sikisma', 'protokol-secimi', 'hazir', 'yeniden-baglaniyor', 'kapali'];

// Bağlantı takılınca hangi adımda kaldığını ve hangi ses sunucusuna gidildiğini gösterir.
function agAsamasi(connection) {
  const networking = connection.state?.networking;
  const durum = networking?.state;
  if (!durum) return 'ağ katmanı hiç başlamadı (ses sunucusu bilgisi gelmedi)';
  const asama = AG_ASAMALARI[durum.code] ?? durum.code;
  return `ağ aşaması: ${asama}, ses sunucusu: ${durum.connectionOptions?.endpoint ?? 'bilinmiyor'}`;
}

// Ses kanalının adının altında çalan şarkıyı gösterir. İzin verilmediyse sessizce atlanır, müzik etkilenmez.
function kanalDurumuYaz(state, yazi) {
  const kanal = yazi ? state.voiceChannel : state.durumKanali;
  state.durumKanali = null;
  if (!kanal?.client?.rest || !kanal.permissionsFor(kanal.guild.members.me)?.has(PermissionFlagsBits.SetVoiceChannelStatus)) return;
  if (yazi) state.durumKanali = kanal;
  kanal.client.rest
    .put(Routes.channelVoiceStatus(kanal.id), { body: { status: yazi } })
    .catch((err) => logger.warn(`Ses kanalının durumu yazılamadı: ${err.message}`));
}

// Panel mesajı hep en altta dursun diye şarkı değişince eskisi silinip yenisi gönderiliyor.
async function sendPanel(state) {
  const eski = state.panelMessage;
  state.panelMessage = null;
  if (eski) await eski.delete().catch(() => {});
  if (!state.current) return;
  kanalDurumuYaz(state, `♪ ${state.current.title}`.slice(0, 200));

  try {
    state.panelMessage = await state.textChannel.send(panel.build(state));
  } catch (err) {
    logger.error('Müzik paneli gönderilemedi', err);
  }
}

// Duraklatma, döngü, karıştırma gibi durum değişiklikleri panelde yerinde güncelleniyor.
async function refreshPanel(guildId) {
  bildir(guildId);
  siradakiniHazirla(guildId); // sırayı değiştiren her işlem paneli tazeler
  await paneliDuzenle(getState(guildId));
}

const SILINMIS_MESAJ = 10008;

async function paneliDuzenle(state) {
  const mesaj = state?.panelMessage;
  if (!mesaj || !state.current) return;
  await mesaj.edit(panel.build(state)).catch((err) => {
    // Panel elle silindiyse her turda yeniden denenmesin.
    if (err?.code === SILINMIS_MESAJ && state.panelMessage === mesaj) state.panelMessage = null;
  });
}

// Paneldeki ilerleme çubuğu kendiliğinden ilerlemez; çalarken arada bir yeniden yazılır.
const PANEL_TAZELEME_MS = 10_000;
setInterval(() => {
  for (const state of guildStates.values()) {
    if (state.player.state.status === AudioPlayerStatus.Playing) paneliDuzenle(state);
  }
}, PANEL_TAZELEME_MS).unref();

function removePanel(state) {
  const mesaj = state.panelMessage;
  state.panelMessage = null;
  if (mesaj) mesaj.delete().catch(() => {});
}

function destroyState(guildId) {
  const state = guildStates.get(guildId);
  if (!state) return;
  guildStates.delete(guildId);
  clearTimeout(state.leaveTimer);
  clearTimeout(state.queueBittiTimer);
  if (state.seekDurum) {
    clearTimeout(state.seekDurum.timer);
    state.seekDurum.bekleyenler.forEach((coz) => coz(false));
    state.seekDurum = null;
  }
  bildir(guildId);
  kanalDurumuYaz(state, null);
  removePanel(state);
  state.onbellek?.temizle();
  state.onbellek = null;
  state.hazir?.birak();
  state.hazir = null;
  try {
    state.killStream?.();
    state.player.stop(true);
    state.connection.destroy();
  } catch {
    // bağlantı zaten kapanmış olabilir, önemli değil
  }
}

function requeueFinished(state) {
  const bitti = state.current;
  if (!bitti || bitti.failed) return;

  if (state.loop === 'sarki' && !state.skipRequested) {
    state.queue.unshift(bitti);
  } else if (state.loop === 'kuyruk') {
    state.queue.push(bitti);
  }
}

// Bazı ağlardan Discord'un otomatik seçtiği ses sunucusuna (özellikle c-otp*.discord.media) UDP
// paketleri geçmiyor; bağlantı "udp-el-sikisma" aşamasında ölüyor. Elle bölge seçilince farklı bir
// ses sunucusuna düşüldüğü için sorun kalkıyor. Bot da aynı şeyi kendisi yapabilsin diye
// başarısız bağlantıdan sonra kanalın bölgesi sırayla bu adaylara çevrilip tekrar deneniyor.
const YEDEK_BOLGELER = (process.env.VOICE_REGIONS || 'rotterdam,frankfurt,milan,madrid')
  .split(',')
  .map((b) => b.trim())
  .filter(Boolean);

// Sağlıklı bir ses el sıkışması 1-3 sn sürer; bölge değişiminden sonra biraz daha uzun olabilir. 20 sn'de hata
// mesajı ve bölge denemeleri çok geç geliyordu (4 bölge ≈ 100 sn sessizlik).
const BAGLANTI_BEKLEME_MS = Number(process.env.VOICE_BAGLANTI_BEKLEME_MS) || 15_000;

// Bölge değişiminden sonra bağlantı kurulan bölge sunucu başına hatırlanır: sonraki oturumda ya da başka bir
// kanalda önce o denenir, her seferinde listeyi baştan 15 sn'lik bekleyişlerle gezmek gerekmez.
const calisanBolgeler = new Map();

// Eski bağlantıyı yıkıp aynı kanala yeni bir bağlantı kurar.
function baglantiyiYenile(state) {
  try {
    state.connection.destroy();
  } catch {
    // zaten kapanmış olabilir
  }
  state.connection = baglantiKur(state.voiceChannel.guild, state.voiceChannel, state.player);
}

async function bolgeDegistirVeYenidenBagla(state, guildId, zamanAsimi) {
  const kanal = state.voiceChannel;
  if (!kanal) return false;

  // Zaman aşımı değil de başka bir hata (DNS, geçici WebSocket hatası) ise bölgeye dokunmadan önce bir kez
  // yeniden bağlanılır: bölge değişimi kalıcıdır ve kanaldaki herkesin bağlantısını kısa süre bozar.
  if (!zamanAsimi && !state.duzYenidenDenendi) {
    state.duzYenidenDenendi = true;
    logger.info(`Ses bağlantısı bölge değiştirilmeden yeniden deneniyor (#${kanal.name}, ${kanal.guild.name})`);
    state.textChannel.send('🔄 Ses bağlantısı kurulamadı, yeniden deniyorum…').catch(() => {});
    baglantiyiYenile(state);
    return true;
  }

  // Kanalın şu anki bölgesi bu oturumda zaten başarısız oldu: aynısını denemek 15 sn'yi boşa harcar.
  const mevcutBolge = kanal.rtcRegion ?? null;
  if (mevcutBolge && !state.denenenBolgeler.includes(mevcutBolge)) state.denenenBolgeler.push(mevcutBolge);

  const adaylar = [calisanBolgeler.get(guildId), ...YEDEK_BOLGELER].filter(Boolean);
  const bolge = adaylar.find((b) => !state.denenenBolgeler.includes(b));
  if (!bolge) return false;

  const izinler = kanal.permissionsFor(kanal.guild.members.me);
  if (!izinler?.has(PermissionFlagsBits.ManageChannels)) {
    logger.warn(`Ses bölgesi değiştirilemedi: "Kanalları Yönet" izni yok (#${kanal.name}, ${kanal.guild.name})`);
    return false;
  }

  state.denenenBolgeler.push(bolge);
  state.sonBolge = bolge;
  logger.info(`Ses bölgesi "${bolge}" olarak deneniyor (#${kanal.name}, ${kanal.guild.name})`);
  state.textChannel
    .send(`🔄 Ses sunucusuna bağlanamadım, kanalın bölgesini **${bolge}** olarak deniyorum…`)
    .catch(() => {});

  try {
    await kanal.setRTCRegion(bolge, 'Otomatik ses sunucusuna bağlanılamadı');
  } catch (err) {
    logger.error(`Ses bölgesi "${bolge}" olarak ayarlanamadı`, err);
    return false;
  }

  baglantiyiYenile(state);
  return true;
}

async function baglantiyiBekle(state, guildId) {
  for (;;) {
    try {
      await entersState(state.connection, VoiceConnectionStatus.Ready, BAGLANTI_BEKLEME_MS);
      // Bölge değiştirilip bağlantı kurulduysa o bölge hatırlanır.
      if (state.sonBolge) calisanBolgeler.set(guildId, state.sonBolge);
      return true;
    } catch (err) {
      // entersState süre dolunca AbortError ile reddeder; başka hata (ağ/DNS) gerçek zaman aşımı değildir.
      const zamanAsimi = err?.name === 'AbortError';
      logger.error(
        `Sesli kanala bağlanılamadı (sunucu: ${guildId}, ${zamanAsimi ? 'zaman aşımı' : 'hata'}, durum: ${state.connection.state.status}, ${agAsamasi(state.connection)})`,
        err
      );

      // State bu arada yok edilmişse (stop, kanal boşaldı vb.) uğraşmayı bırak.
      if (getState(guildId) !== state) return false;

      if (await bolgeDegistirVeYenidenBagla(state, guildId, zamanAsimi)) continue;

      const sebep = state.denenenBolgeler.length
        ? `Denediğim bölgeler: ${state.denenenBolgeler.join(', ')}. Kanalın **Bölge Geçersiz Kılma** ayarını elle değiştirmeyi dene.`
        : 'Kanalda **Bağlan**, **Konuş** ve bölge değiştirebilmem için **Kanalları Yönet** iznim var mı bir bak.';
      state.textChannel.send(`❌ Sesli kanala bağlanamadım. ${sebep}`).catch(() => {});
      destroyState(guildId);
      return false;
    }
  }
}

// Bir şarkının Mix listesi tek sefer çekilip saklanıyor; şarkı çalarken önceden istenince sıradakine
// geçiş beklemesiz oluyor. Hata olursa önbellek bırakılıyor ki sonraki denemede tekrar çekilsin.
function mixGetir(state, seed) {
  const id = ytdlp.videoIdOf(seed?.url);
  if (!id) return Promise.resolve([]);

  if (!state.mixOnbellek.has(id)) {
    const adaylar = ytdlp.getMix(id).catch((err) => {
      logger.error(`Otomatik oynatma için Mix listesi çekilemedi (video: ${id})`, err);
      state.mixOnbellek.delete(id);
      return [];
    });
    state.mixOnbellek.set(id, adaylar);
  }
  return state.mixOnbellek.get(id);
}

// Kullanıcının açtığı son şarkının ve son çalanın Mix'leri; yalnız bu ikisi saklanır.
function mixleriGetir(state) {
  const kaynaklar = [state.sonIstenen ?? state.sonCalinan, state.sonCalinan];
  const gerekli = kaynaklar.map((t) => ytdlp.videoIdOf(t?.url));
  for (const id of state.mixOnbellek.keys()) if (!gerekli.includes(id)) state.mixOnbellek.delete(id);
  return Promise.all(kaynaklar.map((t) => mixGetir(state, t)));
}

// YouTube'un Mix'lerinden, kullanıcının açtığı şarkıya en yakın ve henüz çalınmamış şarkıyı seçer.
async function otomatikSarkiBul(state) {
  const adaylar = kalite.ortaklariOneAl(...(await mixleriGetir(state)));
  const yeniler = adaylar.filter((t) => {
    const id = ytdlp.videoIdOf(t.url);
    return id && !state.calinanlar.includes(id) && !(t.duration > OTOMATIK_MAX_SURE_SN);
  });
  // Slowed/nightcore/8D/karaoke gibi parçalar elenir, resmî kaynaklar (Topic, VEVO, Official) öne alınır.
  const secilen = kalite.enIyiniSec(yeniler);
  return secilen ? { ...secilen, requestedBy: OTOMATIK_EKLEYEN } : null;
}

function otomatikOnYukle(state) {
  if (state.autoplay && state.queue.length === 0 && state.sonCalinan) mixleriGetir(state);
}

// Şarkıyı arka planda belleğe indirir. `onbellek` hazır olunca çözülür; indirilemezse ya da Opus değilse null olur
// (şarkı sırası gelince her zamanki yoldan, yeniden denemelerle açılır; kanala bir şey yazılmaz).
function oncedenIndir(state, track) {
  let onb = null;
  let birakildi = false;
  const { stream, kill } = ytdlp.createStream(track.url, (err) => {
    logger.warn(`Sıradaki şarkı önceden hazırlanırken hata [${track.title}]: ${err.message}`);
    if (onb && state.onbellek === onb && state.current) akisKoptu(state, state.current, err); // bu arada çalmaya başlamış
    else if (onb) onb.eksik = true;
  }, null, true);
  const birak = () => {
    birakildi = true;
    kill();
    onb?.temizle();
  };
  const onbellek = akisiTani(stream)
    .then(({ stream: kaynak, type }) => {
      if (!birakildi && type === StreamType.WebmOpus) return (onb = paketOnbellegi.onbellekKur(track.url, kaynak, kill));
      kill();
      return null;
    })
    .catch(() => {
      kill();
      return null;
    });
  return { url: track.url, onbellek, birak };
}

// Çalan şarkı başlar başlamaz sıradakini belleğe indirir; geçişte ~10 sn'lik YouTube beklemesi olmaz. Sıra değişince
// yeniden çağrılır: hazırlanan artık sıradaki değilse bırakılır. Aynı anda en fazla bir şarkı hazır tutulur.
async function siradakiniHazirla(guildId) {
  const state = getState(guildId);
  const calan = state?.current;
  // Çalan şarkının kendisi açılırken onunla yarışmasın; çalmaya başlayınca playNext yeniden çağırır.
  if (!calan || state.player.state.status === AudioPlayerStatus.Idle) return;

  let sonraki = state.loop === 'sarki' ? null : state.queue[0];
  const otomatik = () => state.autoplay && state.loop === 'kapali' && state.queue.length === 0;
  if (otomatik()) {
    sonraki = await otomatikSarkiBul(state);
    if (getState(guildId) !== state || state.current !== calan || !otomatik()) return;
  }
  if (sonraki?.url === calan.url || !paketOnbellegi.onbellegeUygunMu(sonraki?.duration)) sonraki = null;
  if (state.hazir?.url === sonraki?.url) return;
  state.hazir?.birak();
  state.hazir = sonraki && oncedenIndir(state, sonraki);
}

// Çalmaya başlamış şarkının indirmesi yarıda koptu.
function akisKoptu(state, track, err) {
  logger.error('yt-dlp hatası', err);
  // Döngü modunda bozuk şarkı sonsuza kadar yeniden denenmesin.
  track.failed = true;
  // İndirme yarıda kesildiyse bellekteki paketler eksiktir: tekrar çalma/sarma bunlara güvenmesin.
  if (state.onbellek?.url === track.url) state.onbellek.eksik = true;
  if (state.current === track) {
    state.textChannel.send(`⚠️ **${track.title}** çekilemedi: ${ytdlp.kisaHata(err)}.`).catch(() => {});
  }
}

function calinanlaraEkle(state, track) {
  const id = ytdlp.videoIdOf(track.url);
  if (!id) return;
  state.calinanlar = state.calinanlar.filter((c) => c !== id);
  state.calinanlar.push(id);
  if (state.calinanlar.length > CALINAN_HAFIZA) state.calinanlar.shift();
}

// Tek bir yt-dlp isteği açar. `acilis` ilk ses gelince akış ve türüyle çözülür, gelmezse sebebiyle reddedilir.
// `onKopma` yalnız ses başladıktan sonraki kopmalar içindir.
function akisAc(url, istemci, onKopma) {
  let basladi = false;
  let baslangicHatasi = null;
  const { stream, kill, stderrSon, kapandi } = ytdlp.createStream(url, (err) => {
    if (basladi) onKopma(err);
    else baslangicHatasi = err;
  }, istemci);

  const acilis = (async () => {
    try {
      // Akışın türü ilk baytlardan anlaşılır: YouTube Opus (WebM) verirse paketler Discord'a olduğu gibi gider
      // (ffmpeg'le çözüp yeniden kodlama yok); başka bir biçimse ffmpeg'e dönüştürtülür.
      const sonuc = await akisiTani(stream);
      if ((stream.bytesRead ?? 0) === 0) {
        // Veri gelmeden kapandı (yt-dlp hata verdi). Sebebi için süreç çıkışını kısa süre bekle.
        await Promise.race([kapandi, bekle(1500)]);
        throw baslangicHatasi ?? new Error(stderrSon() || 'akış veri vermeden kapandı');
      }
      basladi = true;
      return { ...sonuc, kill };
    } catch (err) {
      kill();
      // Zaman aşımında süreç öldürüldüğü için onError çağrılmaz; sebep stderr'den alınır.
      throw baslangicHatasi ?? (stderrSon() ? new Error(`${err.message}: ${stderrSon()}`) : err);
    }
  })();
  return { acilis, kill };
}

// YouTube hızlı istekte doğrulama isterse bir süre hiç denenmez: her şarkıda boşuna istek atılmasın.
const HIZLI_YOL_ARA_MS = 60 * 60_000;
let hizliYolKapaliSon = 0;

// Hızlı istek ara sıra (denemede 8'de 3) 403 alıyor ve yenisi genelde açılıyor: bir kez daha istenir, o da normal
// istekten önce yetişebilir.
function hizliAkisAc(url, onKopma) {
  let kapatildi = false;
  let istek = akisAc(url, ytdlp.HIZLI_ISTEMCI, onKopma);
  const acilis = istek.acilis
    .catch((err) => {
      if (kapatildi || !/HTTP Error 403/.test(err.message)) throw err;
      istek = akisAc(url, ytdlp.HIZLI_ISTEMCI, onKopma);
      return istek.acilis;
    })
    .catch((err) => {
      if (ytdlp.dogrulamaHatasiMi(err)) hizliYolKapaliSon = Date.now() + HIZLI_YOL_ARA_MS;
      if (!kapatildi) logger.info(`Hızlı istek açılamadı: ${err.message}`);
      throw err;
    });
  return {
    acilis,
    kill() {
      kapatildi = true;
      istek.kill();
    },
  };
}

// Normal ve hızlı istekten ilk ses veren kazanır, öteki kapatılır. İkisi de olmazsa normal isteğin hatası geçerlidir.
async function ilkSesVeren(normal, hizli) {
  const yarisan = [normal, hizli].map((istek) => istek.acilis.then((sonuc) => ({ istek, sonuc })));
  const { istek, sonuc } = await Promise.any(yarisan).catch((err) => {
    throw err.errors[0];
  });
  (istek === hizli ? normal : hizli).kill();
  logger.info(`Açılışı ${istek === hizli ? 'hızlı' : 'normal'} istek kazandı`);
  return sonuc;
}

// YouTube'dan şarkı akışını başlatır ve ilk verinin geldiğini doğrular. İlk veri gelmezse (yt-dlp takıldı ya da
// veri vermeden kapandı) bir kez daha dener; böylece geçici bir sorun şarkıyı atlatmaz. YouTube bot doğrulaması
// isterse şarkı en fazla 3 kez baştan istenir (bkz. ytdlp.YENIDEN_DENEME_ADIMLARI). Başlatma sırasında
// şarkı atlandı/durduruldu ise `null` döner. Yeniden deneme sonuç vermezse hata fırlatır (sebep mesajında).
async function akisBaslat(state, next, guildId) {
  let dogrulamaHatasi = null;
  let istemci = null;
  const denemeSayisi = ytdlp.YENIDEN_DENEME_ADIMLARI.length;
  const adimlar = ytdlp.YENIDEN_DENEME_ADIMLARI.flatMap((istemciler, i) =>
    istemciler.map((ad, j) => ({ istemci: ad, no: i + 1, bekle: j === 0 }))
  );
  const vazgecildi = () => getState(guildId) !== state || state.current !== next || state.skipRequested;
  // Denemeler tek mesajda gösterilir, sonuç belli olunca silinir.
  let not = null;
  const notYaz = (yazi) => {
    const onceki = not;
    not = (async () => {
      const mesaj = await onceki;
      return mesaj ? mesaj.edit(yazi) : state.textChannel.send(yazi);
    })().catch(() => null);
  };
  const notSil = () => not?.then((mesaj) => mesaj?.delete()).catch(() => {});

  for (let deneme = 1; ; deneme++) {
    const koptu = (err) => akisKoptu(state, next, err);
    const normal = akisAc(next.url, istemci, koptu);
    const hizli = deneme === 1 && Date.now() > hizliYolKapaliSon ? hizliAkisAc(next.url, koptu) : null;
    state.killStream = () => {
      normal.kill();
      hizli?.kill();
    };

    try {
      const sonuc = await (hizli ? ilkSesVeren(normal, hizli) : normal.acilis);
      notSil();
      return sonuc;
    } catch (hata) {
      // Başlatma sırasında şarkı atlandı ya da durduruldu: hata değil, vazgeçildi.
      if (vazgecildi()) {
        notSil();
        return null;
      }
      if (ytdlp.dogrulamaHatasiMi(hata)) dogrulamaHatasi ??= hata;
      // Doğrulama bir kez istendiyse sonraki hata ne olursa olsun kalan oynatıcılar da denenir.
      const adim = dogrulamaHatasi ? adimlar.shift() : null;
      if (dogrulamaHatasi ? !adim : deneme >= AKIS_DENEME || !ytdlp.yenidenDenenebilirMi(hata)) {
        notSil();
        if (dogrulamaHatasi) dogrulamaHatasi.yenidenDeneme = denemeSayisi;
        throw dogrulamaHatasi ?? hata;
      }

      logger.warn(`Şarkı başlatılamadı, yeniden deneniyor${adim ? ` (${adim.no}/${denemeSayisi}, oynatıcı: ${adim.istemci ?? 'normal'})` : ''} [${next.title}]: ${hata.message}`);
      if (!adim) {
        notYaz(`⏳ **${next.title}** hazırlanırken takıldı, bir kez daha deniyorum…`);
        continue;
      }
      istemci = adim.istemci;
      if (!adim.bekle) continue;
      notYaz(`⏳ YouTube **${next.title}** için doğrulama istedi, yeniden deniyorum (${adim.no}/${denemeSayisi})…`);
      await bekle(YENIDEN_DENEME_ARASI_MS);
      if (vazgecildi()) {
        notSil();
        return null;
      }
    }
  }
}

async function playNext(guildId) {
  const state = guildStates.get(guildId);
  if (!state) return;

  requeueFinished(state);
  state.skipRequested = false;

  let next = state.queue.shift();
  if (!next && state.autoplay && state.sonCalinan) {
    // Arama sürerken /play gelirse enqueueMany ayrıca playNext başlatmasın diye bayrak tutuluyor.
    state.current = null;
    state.otomatikAraniyor = true;
    const oneri = await otomatikSarkiBul(state);
    state.otomatikAraniyor = false;
    if (getState(guildId) !== state) return;

    // Bu arada biri şarkı eklediyse önce onunki çalsın; otomatik oynatma kapatıldıysa öneri atılır.
    next = state.queue.shift() ?? (state.autoplay ? oneri : null);
    if (!next && state.autoplay) {
      state.textChannel.send('♾️ Otomatik oynatma için yeni bir şarkı bulamadım.').catch(() => {});
    }
  }
  // Önceden indirilen şarkı buysa kullanılır, değilse bırakılır.
  let { hazir } = state;
  state.hazir = null;
  if (hazir && hazir.url !== next?.url) {
    hazir.birak();
    hazir = null;
  }
  if (!next) {
    state.current = null;
    bildir(guildId);
    kanalDurumuYaz(state, null);
    removePanel(state); // çalan yokken panelin düğmeleri işe yaramaz
    // Boşta beklerken paket önbelleği (≤20 MB) bellekte tutulmasın.
    state.onbellek?.temizle();
    state.onbellek = null;
    // Sıra bitince hemen çıkmıyoruz; kısa süre içinde yeni şarkı eklenirse (enqueueMany bu timer'ı
    // temizler) kanalda kalınmaya devam edilsin diye bekliyoruz.
    clearTimeout(state.queueBittiTimer);
    state.queueBittiTimer = setTimeout(() => {
      if (getState(guildId) !== state) return;
      if (state.current || state.queue.length > 0) return;
      destroyState(guildId);
    }, SIRA_BITTI_BEKLEME_MS);
    return;
  }

  state.current = next;
  bildir(guildId);
  // Döngüde aynı şarkı nesnesi yeniden çalınıyor; önceki seek'in ofseti süre göstergesini bozmasın.
  next.seekOffsetMs = 0;
  next.sarmaNotu = null;
  state.sonCalinan = next;
  if (next.requestedBy !== OTOMATIK_EKLEYEN) state.sonIstenen = next;
  calinanlaraEkle(state, next);
  state.killStream?.();
  state.killStream = hazir?.birak; // atlanır ya da durdurulursa hazırlık da kesilir

  // Önceki şarkının paket önbelleği: aynı şarkı yeniden çalınıyorsa (tekrar modu) YouTube'a gitmeden oradan çalınır,
  // değilse bellek bırakılır.
  let tekrarOnbellek = null;
  if (state.onbellek) {
    const onb = state.onbellek;
    if (onb.url === next.url && onb.tamamlandi && !onb.eksik && !next.failed) {
      tekrarOnbellek = onb;
    } else {
      onb.temizle();
      state.onbellek = null;
    }
  }

  // Ses, kanala bağlanırken istenir; bağlantı süresi ayrıca beklenmez.
  const acilis = tekrarOnbellek || hazir ? null : akisBaslat(state, next, guildId);
  acilis?.catch(() => {}); // sonucu aşağıda alınır; bağlantı kurulamazsa hatası sahipsiz kalmasın

  // Bağlantı hazır olmadan çalmaya başlarsak ses gitmiyor ve hiçbir hata da çıkmıyor.
  if (!(await baglantiyiBekle(state, guildId))) return;

  // Bağlantı beklenirken durum yok edildiyse ya da şarkı atlandıysa (skip bekleyen şarkıyı da geçer) vazgeç.
  if (getState(guildId) !== state || state.current !== next) return;
  if (state.skipRequested) {
    playNext(guildId);
    return;
  }

  try {
    if (tekrarOnbellek) {
      if (getState(guildId) !== state || state.current !== next || state.skipRequested || tekrarOnbellek.temizlendi) {
        if (getState(guildId) === state && state.current === next) playNext(guildId);
        return;
      }
      logger.info(`Önbellekten tekrar çalınıyor (YouTube'a gidilmedi) [${next.title}]`);
      state.player.play(createAudioResource(tekrarOnbellek.okuyucu(0), { inputType: StreamType.Opus }));
      sendPanel(state);
      otomatikOnYukle(state);
      siradakiniHazirla(guildId);
      return;
    }

    if (hazir) {
      const onb = await hazir.onbellek; // indirme sürüyorsa baştan başlamak yerine onu bekler
      if (getState(guildId) !== state || state.current !== next || state.skipRequested) {
        hazir.birak();
        if (getState(guildId) === state && state.current === next) playNext(guildId);
        return;
      }
      if (onb && !onb.eksik && !onb.temizlendi) {
        state.onbellek = onb;
        state.killStream = onb.kill;
        logger.info(`Önceden hazırlanmış şarkı çalınıyor [${next.title}]`);
        state.player.play(createAudioResource(onb.okuyucu(0), { inputType: StreamType.Opus }));
        sendPanel(state);
        otomatikOnYukle(state);
        siradakiniHazirla(guildId);
        return;
      }
      hazir.birak();
    }

    const baslatilan = await (acilis ?? akisBaslat(state, next, guildId));

    // Başlatma sırasında şarkı atlandıysa ya da durduruldu: bu akış çalınmaz.
    if (!baslatilan) {
      if (getState(guildId) === state && state.current === next) playNext(guildId);
      return;
    }
    const { stream: kaynak, type, kill } = baslatilan;

    // Başlatma bittiği anda şarkı atlandıysa ya da bağlantı kapandıysa bu akışı çalma.
    if (getState(guildId) !== state || state.current !== next || state.skipRequested) {
      kill();
      if (getState(guildId) === state && state.current === next) playNext(guildId);
      return;
    }

    // "webm/opus" = dönüştürmesiz doğrudan geçiş; "arbitrary" = ffmpeg ile dönüştürülen yedek yol.
    let resource;
    if (type === StreamType.WebmOpus && paketOnbellegi.onbellegeUygunMu(next.duration)) {
      // Opus paketleri bellekte tutulur (süre sınırın altındaysa): çalma ve sarma bu diziden yapılır, sarma için
      // YouTube'a yeni istek gerekmez. Uzun içerikler ya da süresi bilinmeyenler aşağıdaki gibi akıştan çalınır.
      const onb = paketOnbellegi.onbellekKur(next.url, kaynak, kill);
      state.onbellek = onb;
      state.killStream = onb.kill;
      logger.info(`Akış türü [${next.title}]: ${type} (bellek önbelleği açık)`);
      resource = createAudioResource(onb.okuyucu(0), { inputType: StreamType.Opus });
    } else {
      logger.info(`Akış türü [${next.title}]: ${type}`);
      resource = createAudioResource(kaynak, { inputType: type });
    }
    state.player.play(resource);
    sendPanel(state);
    otomatikOnYukle(state);
    siradakiniHazirla(guildId);
  } catch (err) {
    logger.error('Şarkı çalınırken hata oluştu', err);
    state.killStream?.();
    next.failed = true;
    // Durum bu arada yok edildiyse ya da şarkı değiştiyse kullanıcıya hata yazma, zinciri sürdürme.
    if (getState(guildId) !== state || state.current !== next) return;
    const deneme = err.yenidenDeneme ? ` ${err.yenidenDeneme} kez yeniden denedim, olmadı.` : '';
    state.textChannel.send(`⚠️ **${next.title}** çalınamadı: ${ytdlp.kisaHata(err)}.${deneme} Sıradakine geçiyorum.`).catch(() => {});
    playNext(guildId);
  }
}

// Bağlantı hem ilk kurulumda hem de bölge değişiminden sonra aynı şekilde kuruluyor.
function baglantiKur(guild, voiceChannel, player) {
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
  });

  connection.subscribe(player);

  // Bağlantı durumları, "çalmıyor ama hata da yok" vakalarını ayıklamak için loglanıyor.
  connection.on('stateChange', (eski, yeni) => {
    // Hazır olan bağlantının ses sunucusunu da yazıyoruz; çalışan ve çalışmayan sunucuları kıyaslamayı sağlıyor.
    const ek = yeni.status === VoiceConnectionStatus.Ready ? ` (${agAsamasi(connection)})` : '';
    logger.info(`Ses bağlantısı [${guild.name}]: ${eski.status} -> ${yeni.status}${ek}`);
  });

  // Ağ hataları (UDP/WebSocket) bağlantıda 'error' olayıyla yayınlanıyor; dinleyici yoksa Node bunu yakalanmamış
  // istisna sayıp süreci çökertir (Docker botu yeniden başlatır, kuyruk ve çalan şarkı kaybolur).
  connection.on('error', (err) => {
    logger.error(`Ses bağlantısı hatası [${guild.name}]`, err);
  });

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      // Bu bağlantı artık geçerli değilse (bölge değişiminde eskisi yıkılıp yenisi kuruldu) yeni durumu yok etme:
      // eskiden 5 sn sonra bot yeni bağlantıyla birlikte sessizce kanaldan çıkıyordu.
      if (getState(guild.id)?.connection !== connection) return;
      destroyState(guild.id);
    }
  });

  return connection;
}

function createState(guild, voiceChannel, textChannel) {
  // Varsayılan 5 kare (~100 ms) veri gelmezse oynatıcı şarkıyı bitmiş sayıp Idle'a geçiyor ve playNext
  // sıradakine atlıyor. Ağ/yt-dlp kısa takılınca şarkı atlamasın diye tolerans yükseltildi; şarkı gerçekten
  // bittiğinde akış kapandığı için Idle yine anında tetiklenir.
  const player = createAudioPlayer({ behaviors: { maxMissedFrames: 250 } });
  const connection = baglantiKur(guild, voiceChannel, player);

  const state = {
    connection,
    player,
    queue: [],
    current: null,
    textChannel,
    voiceChannel,
    loop: 'kapali',
    autoplay: false,
    otomatikAraniyor: false,
    sonCalinan: null,
    sonIstenen: null,
    calinanlar: [],
    mixOnbellek: new Map(),
    skipRequested: false,
    leaveTimer: null,
    queueBittiTimer: null,
    panelMessage: null,
    durumKanali: null,
    onbellek: null,
    hazir: null,
    denenenBolgeler: [],
    sonBolge: null,
    duzYenidenDenendi: false,
  };

  player.on('stateChange', (eski, yeni) => {
    logger.info(`Oynatıcı [${guild.name}]: ${eski.status} -> ${yeni.status}`);
    bildir(guild.id);
  });

  player.on(AudioPlayerStatus.Idle, () => playNext(guild.id));
  // Hatadan sonra oynatıcı zaten Idle'a geçip playNext'i tetikliyor; burada tekrar çağırmak şarkı atlatır.
  player.on('error', (err) => {
    logger.error('Ses oynatıcı hatası', err);
    if (state.current) {
      state.current.failed = true;
      textChannel.send(`⚠️ **${state.current.title}** çalınırken hata oldu (${err.message}), sıradakine geçiyorum.`).catch(() => {});
    }
  });

  guildStates.set(guild.id, state);
  return state;
}

function enqueueMany(guild, voiceChannel, textChannel, tracks) {
  // Boşta bekleyen bot (sıra bitmiş) başka kanaldaysa bu kanaldan yeni oturum açılsın.
  const eski = guildStates.get(guild.id);
  if (eski && eski.voiceChannel.id !== voiceChannel.id && !eski.current && eski.queue.length === 0) stop(guild.id);

  const state = guildStates.get(guild.id) || createState(guild, voiceChannel, textChannel);
  const willStartImmediately = !state.current && state.queue.length === 0 && !state.otomatikAraniyor;

  state.queue.push(...tracks);

  if (willStartImmediately) {
    clearTimeout(state.queueBittiTimer);
    state.queueBittiTimer = null;
    playNext(guild.id);
  } else refreshPanel(guild.id); // paneldeki sıra listesi hemen güncellensin

  return willStartImmediately;
}

function enqueue(guild, voiceChannel, textChannel, track) {
  return enqueueMany(guild, voiceChannel, textChannel, [track]);
}

function skip(guildId) {
  const state = getState(guildId);
  if (!state) return;
  state.skipRequested = true;
  const { killStream } = state; // duraklatılmışken stop() sıradakini hemen başlatır; onun hazırlığı kesilmesin
  // Normal stop() önce birkaç sessiz kare çalar; duraklatılmış oynatıcı kare işlemediği için hiç durmuyordu.
  state.player.stop(panel.duraklatilmis(state));
  // Şarkı henüz çalmıyorsa (yt-dlp ilk veriyi bekliyor) player boşta olduğu için stop() etkisiz kalıyordu ve
  // bayrak ancak 45 sn sonra okunuyordu. Akışı kesmek, bekleyen başlatmanın hemen vazgeçmesini sağlar.
  killStream?.();
}

// Panelde seçilen şarkının sıradaki yeri. Liste ekrandayken sıra değişmiş olabilir: numara tutmuyorsa video
// kimliğiyle aranır, şarkı artık sırada değilse -1 döner.
function siradaBul(state, sira, videoId) {
  const ayni = (t) => (ytdlp.videoIdOf(t?.url) ?? '') === videoId;
  return ayni(state.queue[sira]) ? sira : state.queue.findIndex(ayni);
}

// Panelin sıra listesinden seçilen şarkıya geçer, ondan öncekiler atlanır. Şarkı artık sırada değilse false döner.
function siradanGec(guildId, sira, videoId) {
  const state = getState(guildId);
  if (!state?.current) return false;
  const yer = siradaBul(state, sira, videoId);
  if (yer < 0) return false;
  const atlananlar = state.queue.splice(0, yer);
  if (state.loop === 'kuyruk') state.queue.push(...atlananlar); // sıra tekrarında hiçbir şarkı kaybolmaz
  skip(guildId);
  return true;
}

const SIRA_HEDEFLERI = { bas: () => 0, yukari: (yer) => yer - 1, asagi: (yer) => yer + 1, son: () => Infinity, cikar: () => null };

// Sıradaki bir şarkıyı taşır ya da çıkarır. `islem` SIRA_HEDEFLERI'nden biri ya da 0'dan başlayan yeni yerdir.
// Şarkının yeni yerini, çıkarıldıysa -1'i, şarkı artık sırada değilse null döner.
function siraDuzenle(guildId, sira, videoId, islem) {
  const state = getState(guildId);
  if (!state?.current) return null;
  const yer = siradaBul(state, sira, videoId);
  if (yer < 0) return null;
  const hedef = typeof islem === 'number' ? islem : SIRA_HEDEFLERI[islem](yer);
  const [sarki] = state.queue.splice(yer, 1);
  let yeni = -1;
  if (hedef !== null) {
    yeni = Math.max(0, Math.min(hedef, state.queue.length));
    state.queue.splice(yeni, 0, sarki);
  }
  refreshPanel(guildId); // ilk sıradaki değiştiyse önceden hazırlanan şarkı da yenilenir
  return yeni;
}

// Oynatıcı zaten Idle'sa player.stop() hiçbir olay tetiklemiyor ve bot kanalda asılı kalıyordu;
// bu yüzden kuyruğun boşalmasını beklemeden bağlantıyı doğrudan kapatıyoruz.
function stop(guildId) {
  const state = getState(guildId);
  if (!state) return;
  state.queue = [];
  state.loop = 'kapali';
  state.skipRequested = true;
  state.current = null;
  destroyState(guildId);
}

function pause(guildId) {
  const state = getState(guildId);
  if (!state) return;
  state.player.pause();
  refreshPanel(guildId);
}

function resume(guildId) {
  const state = getState(guildId);
  if (!state) return;
  state.player.unpause();
  refreshPanel(guildId);
}

// Çalan şarkıyı belirtilen saniyeden itibaren yeniden başlatır.
// Eski akış, yeni akış hazır olana kadar çalmaya devam eder. Önceden hemen öldürülüyordu: yeni akış
// (yt-dlp + ffmpeg) saniyelerce gelmeyince oynatıcı boşa düşüp Idle oluyor, playNext de şarkıyı atlatıyordu.
async function seek(guildId, saniye) {
  const state = getState(guildId);
  if (!state?.current) return false;

  const hedef = state.current;

  // Şarkı bellekte tutuluyorsa sarma, paket dizisinde konum değiştirmekten ibaret: ağ yok, ffmpeg yok, anında.
  const onb = state.onbellek;
  if (onb && !onb.temizlendi && !onb.eksik && onb.url === hedef.url) {
    let index = Math.round((saniye * 1000) / paketOnbellegi.PAKET_MS);
    // Şarkının sonunu aşan hedef son pakete çekilir (şarkı bitip sıradakine geçilir); inmemiş bölüme sarılırsa
    // okuyucu paketler gelene kadar bekler.
    if (onb.tamamlandi) index = Math.min(index, Math.max(0, onb.paketler.length - 1));
    hedef.seekOffsetMs = index * paketOnbellegi.PAKET_MS;
    state.player.play(createAudioResource(onb.okuyucu(index), { inputType: StreamType.Opus }));
    refreshPanel(guildId);
    return true;
  }

  let akis;
  let girdi;
  try {
    // Geri çağrı yalnızca akış başladıktan SONRAKİ kopmalar içindir; başlatma hataları fırlatılıp aşağıda yakalanır.
    akis = await ytdlp.createSeekStream(hedef.url, saniye, (err) => {
      logger.error('yt-dlp/ffmpeg seek hatası (akış başladıktan sonra)', err);
      if (state.current === hedef) {
        state.textChannel.send(`⚠️ **${hedef.title}** için saniyeye gidilemedi: ${ytdlp.kisaHata(err)}.`).catch(() => {});
      }
    });
    // Opus paketleri kopyalandıysa (Ogg) türü tespit edilip olduğu gibi gönderilir; yoksa ham PCM'dir.
    girdi = akis.opus ? await akisiTani(akis.stream) : { stream: akis.stream, type: StreamType.Raw };
  } catch (err) {
    // Yeni akış başlatılamadı: eski akışa dokunulmadı, çalan şarkı kesilmeden devam ediyor.
    akis?.kill();
    logger.error('Seek akışı başlatılamadı (çalan şarkı devam ediyor)', err);
    if (state.current === hedef) {
      state.textChannel.send(`⚠️ **${hedef.title}** için saniyeye gidilemedi: ${ytdlp.kisaHata(err)}.`).catch(() => {});
    }
    return false;
  }

  // Bu arada şarkı değişmiş ya da state yok edilmişse yeni akışı hemen kapat.
  if (getState(guildId) !== state || state.current !== hedef) {
    akis.kill();
    return false;
  }

  // Yeni akış hazır: önce oynatıcıya veriyoruz (eski kaynağı o bırakır), sonra eski süreci öldürüyoruz.
  const eskiKill = state.killStream;
  state.killStream = akis.kill;
  hedef.seekOffsetMs = saniye * 1000;
  const resource = createAudioResource(girdi.stream, { inputType: girdi.type });
  state.player.play(resource);
  eskiKill?.();
  refreshPanel(guildId);
  return true;
}

// Hızlı art arda tıklamalar tek bir seek'e birleştirilir: her tıklama ayrı yt-dlp/ffmpeg başlatırsa
// süreçler birbirine girip ses donuyordu. Hedef saniye tıklamalar boyunca birikir, kısa bir sessizlikten
// sonra bir kez gidilir; seek sürerken gelen tıklamalar bitince bir tur daha çalıştırılır.
const SEEK_BEKLEME_MS = 500;

async function seekDongusu(guildId, state, durum) {
  durum.calisiyor = true;
  for (;;) {
    const hedef = durum.hedef;
    const bekleyenler = durum.bekleyenler;
    durum.bekleyenler = [];
    durum.degisti = false;

    let sonuc = false;
    // Bekleme sırasında şarkı değiştiyse eski şarkının hedefine gitmeyelim.
    if (getState(guildId) === state && state.current === durum.parca) {
      try {
        sonuc = await seek(guildId, hedef);
      } catch (err) {
        logger.error('Seek işlenemedi', err);
      }
    }
    bekleyenler.forEach((coz) => coz(sonuc));

    if (!durum.degisti) break;
  }
  if (state.seekDurum === durum) state.seekDurum = null;
}

// Çalma konumunu `delta` saniye kaydırır (negatif = geri). Dönen söz, birleştirilen seek bitince çözülür.
function seekBy(guildId, delta) {
  const state = getState(guildId);
  if (!state?.current) return Promise.resolve(false);

  if (!state.seekDurum) {
    state.seekDurum = {
      parca: state.current,
      hedef: panel.elapsedSaniye(state),
      timer: null,
      bekleyenler: [],
      calisiyor: false,
      degisti: false,
    };
  }
  const durum = state.seekDurum;

  const sure = state.current.duration;
  let hedef = Math.max(0, durum.hedef + delta);
  if (Number.isFinite(sure)) hedef = Math.min(hedef, Math.max(0, sure - 2));
  durum.hedef = hedef;

  return new Promise((coz) => {
    durum.bekleyenler.push(coz);
    if (durum.calisiyor) {
      durum.degisti = true;
      return;
    }
    clearTimeout(durum.timer);
    durum.timer = setTimeout(() => seekDongusu(guildId, state, durum), SEEK_BEKLEME_MS);
  });
}

// Çalan şarkının verilen saniyesine gider.
function seekTo(guildId, saniye) {
  const state = getState(guildId);
  if (!state?.current) return Promise.resolve(false);
  return seekBy(guildId, saniye - (state.seekDurum?.hedef ?? panel.elapsedSaniye(state)));
}

function setLoop(guildId, mod) {
  const state = getState(guildId);
  if (!state) return null;
  const yeniMod = mod ?? LOOP_MODLARI[(LOOP_MODLARI.indexOf(state.loop) + 1) % LOOP_MODLARI.length];
  state.loop = yeniMod;
  refreshPanel(guildId);
  return yeniMod;
}

// Açıkken kuyruk bitince YouTube'un otomatik oynatması gibi benzer şarkılarla devam edilir.
function toggleAutoplay(guildId) {
  const state = getState(guildId);
  if (!state) return null;
  state.autoplay = !state.autoplay;
  otomatikOnYukle(state);
  refreshPanel(guildId);
  return state.autoplay;
}

function shuffle(guildId) {
  const state = getState(guildId);
  if (!state) return 0;
  const q = state.queue;
  for (let i = q.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [q[i], q[j]] = [q[j], q[i]];
  }
  refreshPanel(guildId);
  return q.length;
}

function insanSayisi(kanal) {
  return kanal.members.filter((m) => !m.user.bot).size;
}

// Kısa kopmalarda kuyruk kaybolmasın diye kanal boşalınca hemen değil, bekleme süresinden sonra çıkılır.
function checkEmptyChannel(guild) {
  const state = getState(guild.id);
  if (!state) return;

  const kanal = guild.members.me?.voice?.channel;
  if (!kanal) return;

  if (insanSayisi(kanal) > 0) {
    clearTimeout(state.leaveTimer);
    state.leaveTimer = null;
    return;
  }
  if (state.leaveTimer) return;

  state.leaveTimer = setTimeout(() => {
    state.leaveTimer = null;
    if (getState(guild.id) !== state) return;
    const guncelKanal = guild.members.me?.voice?.channel;
    if (guncelKanal && insanSayisi(guncelKanal) > 0) return;

    state.textChannel.send('👋 Kanalda kimse kalmadı, ben de kalkıyorum.').catch(() => {});
    destroyState(guild.id);
  }, BOS_KANAL_BEKLEME_MS);
}

module.exports = {
  LOOP_MODLARI,
  olaylar,
  enqueue,
  enqueueMany,
  getState,
  skip,
  siradaBul,
  siradanGec,
  siraDuzenle,
  stop,
  pause,
  resume,
  seek,
  seekBy,
  seekTo,
  setLoop,
  toggleAutoplay,
  shuffle,
  checkEmptyChannel,
  refreshPanel,
};
