// Arka plan: her sayfanın kendi sahnesi vardır (scenes/<ad>.mp4 ve .jpg), sayfa değişince yumuşakça geçilir.
const layer = $('scene');
const sceneToggle = $('scene-toggle');
// Telefonda ve hareket azaltılmışsa yalnız sabit kare yüklenir.
const canMove = matchMedia('(min-width: 52rem) and (prefers-reduced-motion: no-preference)').matches;
let scenePaused = false;

function applyScenePause() {
  document.body.classList.toggle('still', scenePaused);
  sceneToggle.textContent = scenePaused ? 'Sahneyi oynat' : 'Sahneyi durdur';
  for (const video of layer.children) {
    if (scenePaused) video.pause();
    else video.play().catch(() => {}); // tarayıcı izin vermezse sabit kare kalır
  }
}

function showScene(name) {
  const old = [...layer.children];
  if (old.at(-1)?.dataset.name === name) return;
  const video = document.createElement('video');
  Object.assign(video, { muted: true, loop: true, playsInline: true, poster: `/scenes/${name}.jpg` });
  video.dataset.name = name;
  if (canMove) video.src = `/scenes/${name}.mp4`;
  if (old.length) video.className = 'entering';
  layer.append(video);
  video.offsetWidth; // saydam hali işlensin ki geçiş çalışsın
  video.className = '';
  setTimeout(() => old.forEach((item) => item.remove()), 1300);
  if (canMove) applyScenePause();
}

// Sahnenin önünde ne olduğuna göre: klip varken buğulu, okunacak bir şey varken ayrıca koyu.
function updateScene() {
  const page = document.querySelector('[data-page]:not([hidden])');
  const searching = document.body.classList.contains('searching');
  const drawerOpen = page.querySelector('.drawer:not([hidden])') !== null;
  const reading = searching || drawerOpen || 'plain' in page.dataset;
  document.body.classList.toggle('small-clip', searching || !musicOpen());
  if (!searching && musicOpen()) document.body.classList.remove('clip-closed');
  document.body.classList.toggle('reading', reading);
  document.body.classList.toggle('misty', reading || (musicOpen() && Boolean(state?.title)));
  showScene(page.dataset.scene);
}

sceneToggle.hidden = !canMove;
sceneToggle.addEventListener('click', () => {
  scenePaused = !scenePaused;
  applyScenePause();
});
$('drawers').addEventListener('click', updateScene);
document.addEventListener('statechange', updateScene);
addEventListener('hashchange', updateScene);
updateScene();
