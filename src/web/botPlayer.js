// Sitenin oynatıcısı: demo.js'teki sahte oynatıcıyla aynı işleri botun gerçek müzik motoruyla yapar.
const { AudioPlayerStatus } = require('@discordjs/voice');
const musicManager = require('../music/musicManager');
const { duraklatilmis } = require('../music/panel');
const { videoIdOf } = require('../music/ytdlp');
const { sesEngeli } = require('../commands/music/play');

const EMPTY = { title: null, queue: [], position: 0, paused: false };
const NOT_IN_CHANNEL = 'Kumandayı kullanmak için botla aynı ses kanalında olman lazım.';

function createBotPlayer(guild) {
  const current = () => {
    const state = musicManager.getState(guild.id);
    return state?.current ? state : null;
  };
  const voiceOf = (user) => guild.members.cache.get(user.id)?.voice?.channel;
  // Şarkı seçildi ama ses bağlantısı ya da indirme bitmedi; Discord'da henüz ses yok.
  const isPreparing = (state) => state.player.state.status === AudioPlayerStatus.Idle;
  const say = (channel, text) => channel.send(text).catch(() => {});

  return {
    getState() {
      const state = current();
      if (!state) return EMPTY;
      const { title, url, duration, requestedBy, seekOffsetMs = 0 } = state.current;
      const preparing = isPreparing(state);
      return {
        videoId: videoIdOf(url),
        title,
        duration: duration ?? null,
        requestedBy,
        position: (seekOffsetMs + (state.player.state.resource?.playbackDuration ?? 0)) / 1000,
        paused: preparing || duraklatilmis(state),
        preparing,
        loop: state.loop,
        channel: state.voiceChannel.name,
        queue: state.queue.map((t) => ({ title: t.title, requestedBy: t.requestedBy })),
      };
    },
    onChange: (notify) => musicManager.olaylar.on('degisti', (guildId) => guildId === guild.id && notify()),

    // Discord'daki kuralların aynısı: engel varsa nedenini, yoksa null döndürür.
    denied(user, adding) {
      const channel = voiceOf(user);
      if (adding) return sesEngeli(guild, channel);
      const state = current();
      return state && channel?.id !== state.voiceChannel.id ? NOT_IN_CHANNEL : null;
    },

    add({ videoId, title, duration }, user) {
      const voiceChannel = voiceOf(user);
      // Panel, açık oturumun yazı kanalına gider; oturum yoksa ses kanalının kendi sohbetine.
      const textChannel = musicManager.getState(guild.id)?.textChannel ?? voiceChannel;
      const track = { url: `https://www.youtube.com/watch?v=${videoId}`, title, duration, requestedBy: user.username };
      const started = musicManager.enqueue(guild, voiceChannel, textChannel, track);
      if (!started) say(textChannel, `➕ **${user.username}** siteden sıraya ekledi: **${title}**`);
      return started;
    },
    seek(seconds) {
      const state = current();
      if (!state || isPreparing(state)) return false;
      // seekBy art arda istekleri tek sarmada birleştirir; bekleyen sarma varsa fark onun hedefinden hesaplanır.
      const from = state.seekDurum?.hedef ?? this.getState().position;
      return musicManager.seekBy(guild.id, seconds - from);
    },
    togglePause() {
      const state = current();
      if (!state || isPreparing(state)) return false;
      if (duraklatilmis(state)) musicManager.resume(guild.id);
      else musicManager.pause(guild.id);
      return true;
    },
    skip(_value, user) {
      const state = current();
      if (!state) return false;
      const { title } = state.current;
      musicManager.skip(guild.id);
      say(state.textChannel, `⏭️ **${user.username}** siteden atladı: **${title}**`);
      return true;
    },
    shuffle: () => Boolean(current()) && musicManager.shuffle(guild.id) > 0,
    cycleLoop: () => Boolean(current()) && musicManager.setLoop(guild.id) !== null,
  };
}

module.exports = { createBotPlayer };
