// Sitenin YouTube araması: sonuçlar botun `!play` aramasından (music/arama.js), öneriler YouTube'un öneri adresinden gelir.
const { ara } = require('../music/arama');
const logger = require('../utils/logger');

// Belgelenmemiş bir adres: kapanırsa öneri çıkmaz, arama çalışmaya devam eder.
const SUGGEST_URL = 'https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=tr&oe=utf-8&q=';
const MAX_SUGGESTIONS = 8;
const MAX_REMEMBERED = 1000;

async function fetchSuggestions(query) {
  const res = await fetch(SUGGEST_URL + encodeURIComponent(query), { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json())[1];
}

function createSearch({ search = ara, suggest = fetchSuggestions } = {}) {
  // Çalınacak şarkının adı ve süresi tarayıcıdan değil buradan alınır; sayfa yalnız video kimliği gönderir.
  const found = new Map();

  return {
    async suggest(query) {
      try {
        return (await suggest(query)).slice(0, MAX_SUGGESTIONS);
      } catch (err) {
        logger.warn(`Arama önerileri alınamadı: ${err.message}`);
        return [];
      }
    },
    async search(query) {
      const { videos } = await search(query);
      const tracks = videos.map((v) => ({ videoId: v.videoId, title: v.title, duration: v.seconds || null, author: v.author?.name ?? '' }));
      for (const track of tracks) {
        found.delete(track.videoId); // yeniden bulunan şarkı en yeni sayılsın
        found.set(track.videoId, track);
      }
      for (const id of found.keys()) {
        if (found.size <= MAX_REMEMBERED) break;
        found.delete(id);
      }
      return tracks;
    },
    getTrack: (videoId) => found.get(videoId),
  };
}

module.exports = { createSearch };
