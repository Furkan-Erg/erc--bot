const $ = (id) => document.getElementById(id);
const LOOP_LABELS = { kapali: 'Döngü kapalı', sarki: 'Şarkı tekrarlanıyor', kuyruk: 'Sıra tekrarlanıyor' };
// Klip, botun konumundan bu kadar saniye saparsa düzeltilir; daha küçüğü sürekli takılmaya yol açar.
const MAX_DRIFT = 1;
// Yavaş bağlantıda video yüklenirken art arda sarılıp hiç başlamamasın.
const RESYNC_WAIT_MS = 3000;

let state = null;
let receivedAt = 0;
let dragging = false;
let video = null; // hazır olan YouTube oynatıcısı
let loadedId = null;
let lastResync = 0;

const formatTime = (seconds) => {
  const s = Math.floor(seconds);
  const rest = `${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${rest}` : rest;
};

// Sunucudan son gelen konuma, o andan beri geçen süre eklenir.
function livePosition() {
  const position = state.position + (state.paused ? 0 : (performance.now() - receivedAt) / 1000);
  return state.duration ? Math.min(position, state.duration) : position;
}

function applyState(next) {
  const jumped = state && next && Math.abs(next.position - livePosition()) > MAX_DRIFT;
  state = next;
  receivedAt = performance.now();
  if (jumped) lastResync = 0;
  render();
  tick();
}

const musicOpen = () => !document.querySelector('[data-page="muzik"]').hidden;

function render() {
  document.dispatchEvent(new Event('statechange')); // clip.js düğmelerini günceller
  const playing = Boolean(state?.title);
  $('player').hidden = !playing;
  $('empty').hidden = playing;
  if (musicOpen()) document.title = playing ? `${state.title} | ercü-bot` : 'Müzik | ercü-bot';
  if (!playing) return;

  $('title').textContent = state.title;
  $('requester').textContent = state.requestedBy ? `${state.requestedBy} ekledi.` : '';
  $('channel').textContent = state.preparing ? 'Hazırlanıyor, birazdan başlar.' : state.channel ? `Ses kanalı: ${state.channel}` : '';
  $('duration').textContent = state.duration ? formatTime(state.duration) : 'Süre bilinmiyor';
  $('seek').max = state.duration || 0;
  $('seek').disabled = !state.duration || Boolean(state.preparing);
  $('toggle').disabled = Boolean(state.preparing);
  $('toggle').textContent = state.paused ? 'Devam et' : 'Duraklat';
  $('loop').textContent = LOOP_LABELS[state.loop];
  $('loop').setAttribute('aria-pressed', String(state.loop !== 'kapali'));
  $('shuffle').disabled = state.queue.length < 2;

  $('queue').replaceChildren(
    ...state.queue.map((track) => {
      const item = document.createElement('li');
      const title = document.createElement('span');
      title.textContent = track.title;
      const by = document.createElement('small');
      by.textContent = track.requestedBy ?? '';
      item.append(title, by);
      return item;
    })
  );
  $('queue-empty').hidden = state.queue.length > 0;
}

function drawPosition(seconds) {
  const ratio = state.duration ? seconds / state.duration : 0;
  document.documentElement.style.setProperty('--progress', ratio);
  $('elapsed').textContent = formatTime(seconds);
  $('seek').setAttribute('aria-valuetext', formatTime(seconds));
}

function syncVideo() {
  if (!video) return;
  if (document.body.classList.contains('clip-closed')) {
    if (video.getPlayerState() === YT.PlayerState.PLAYING) video.pauseVideo(); // görünmeyen klip veri harcamasın
    return;
  }
  if (loadedId !== state.videoId) {
    loadedId = state.videoId;
    $('cover').src = state.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(state.videoId)}/hqdefault.jpg` : '';
    showVideo(Boolean(state.videoId));
    if (state.videoId) video.loadVideoById({ videoId: state.videoId, startSeconds: livePosition() });
    lastResync = performance.now();
    return;
  }

  const { PLAYING, PAUSED, CUED } = YT.PlayerState;
  const status = video.getPlayerState();
  if (state.paused && status === PLAYING) video.pauseVideo();
  if (!state.paused && (status === PAUSED || status === CUED)) video.playVideo();

  const drift = Math.abs(video.getCurrentTime() - livePosition());
  if ((status === PLAYING || status === PAUSED) && drift > MAX_DRIFT && performance.now() - lastResync > RESYNC_WAIT_MS) {
    lastResync = performance.now();
    video.seekTo(livePosition(), true);
  }
}

function showVideo(visible) {
  $('video').classList.toggle('unavailable', !visible);
  $('notice').hidden = visible;
}

function tick() {
  if (!state?.title) {
    if (loadedId && video) video.stopVideo();
    loadedId = null;
    return;
  }
  if (!dragging) {
    const position = livePosition();
    $('seek').value = position;
    drawPosition(position);
  }
  syncVideo();
}

async function control(action, value) {
  const res = await fetch('/api/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, value }),
  }).catch(() => null);
  const refusal = res?.status === 403 ? (await res.json()).text : null; // bot nedenini söyler, örneğin başka kanaldasın
  setStatus(res?.ok ? 'Canlı' : refusal ?? 'Komut iletilemedi, tekrar dene', !res?.ok);
}

function seekTo(seconds) {
  const target = Math.max(0, state.duration ? Math.min(seconds, state.duration - 1) : seconds);
  applyState({ ...state, position: target }); // yanıt beklenmeden işaret yerine geçer
  control('seek', target);
}

function setStatus(text, problem = false) {
  $('status').textContent = text;
  $('status').classList.toggle('problem', problem);
}

$('seek').addEventListener('input', (event) => {
  dragging = true;
  $('ride').classList.add('dragging');
  $('bubble').textContent = formatTime(event.target.value);
  drawPosition(Number(event.target.value));
});
$('seek').addEventListener('change', (event) => {
  dragging = false;
  $('ride').classList.remove('dragging');
  seekTo(Number(event.target.value));
});
document.querySelector('.controls').addEventListener('click', ({ target }) => {
  if (target.dataset.jump) seekTo(livePosition() + Number(target.dataset.jump));
  else if (target.dataset.action) control(target.dataset.action);
});

const events = new EventSource('/api/events');
events.onopen = () => setStatus('Canlı');
events.onmessage = (event) => applyState(JSON.parse(event.data));
events.onerror = () => setStatus('Bağlantı koptu, yeniden bağlanılıyor', true);
setInterval(() => tick(), 250);

// Ses Discord'dan geldiği için klip hep sessizdir; kumanda sayfadaki yoldadır.
window.onYouTubeIframeAPIReady = () => {
  const player = new YT.Player('video', {
    width: '100%',
    height: '100%',
    playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0 },
    events: {
      onReady: () => {
        player.mute();
        video = player;
      },
      onError: () => showVideo(false),
    },
  });
};
const api = document.createElement('script');
api.src = 'https://www.youtube.com/iframe_api';
document.head.append(api);
