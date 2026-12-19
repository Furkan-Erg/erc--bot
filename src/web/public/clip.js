// Klibin üstündeki düğmeler ve aramada, öbür sayfalarda görünen küçük, sürüklenebilir hali.
const frame = document.querySelector('.frame');
const over = document.querySelector('.over');
const volume = $('clip-volume');
let lastVolume = 50;
let grab = null; // sürüklerken farenin klip içindeki yeri

function label(button, text) {
  button.ariaLabel = text;
  button.title = text;
}

// Duraklatma herkes için geçerlidir, ses ise yalnız bu sayfadaki klibindir: asıl ses Discord'dan gelir.
function setVolume(value) {
  if (!video) return;
  if (value > 0) {
    lastVolume = value;
    video.setVolume(value);
    video.unMute();
  } else video.mute();
  showVolume(value);
}

function showVolume(value) {
  volume.value = value;
  over.classList.toggle('muted', value === 0);
  label($('clip-mute'), value === 0 ? 'Sesi aç' : 'Sesi kapat');
}

function moveTo(x, y) {
  const { clientWidth, clientHeight } = document.documentElement;
  const clamp = (value, max) => `${Math.max(0, Math.min(value, max))}px`;
  frame.style.setProperty('--mini-x', clamp(x, clientWidth - frame.offsetWidth));
  frame.style.setProperty('--mini-y', clamp(y, clientHeight - frame.offsetHeight));
}

document.addEventListener('statechange', () => {
  over.classList.toggle('paused', Boolean(state?.paused));
  label($('clip-toggle'), state?.paused ? 'Devam et' : 'Duraklat');
});
$('clip-toggle').addEventListener('click', () => control('togglePause'));
$('clip-mute').addEventListener('click', () => setVolume(over.classList.contains('muted') ? lastVolume : 0));
volume.addEventListener('input', () => setVolume(Number(volume.value)));
$('clip-full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : frame.requestFullscreen()));

// Yalnız bu sayfadaki klip kapanır, şarkı Discord'da sürer; Müzik sayfasına dönünce klip geri gelir (scene.js).
$('clip-close').addEventListener('click', () => {
  document.body.classList.add('clip-closed');
  tick();
});

over.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target !== over || !document.body.classList.contains('small-clip')) return;
  const { left, top } = frame.getBoundingClientRect();
  grab = { x: event.clientX - left, y: event.clientY - top };
  over.setPointerCapture(event.pointerId);
});
over.addEventListener('pointermove', (event) => grab && moveTo(event.clientX - grab.x, event.clientY - grab.y));
over.addEventListener('lostpointercapture', () => (grab = null));
// Pencere boyu değişince taşınmış klip ekranın dışında kalmasın, köşesine dönsün.
addEventListener('resize', () => {
  frame.style.removeProperty('--mini-x');
  frame.style.removeProperty('--mini-y');
});
showVolume(0);
