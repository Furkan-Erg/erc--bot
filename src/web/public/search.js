// Arama. Sonuçların açık olup olmadığı adresten okunur (#ara=sorgu), böylece tarayıcının geri tuşu da çalışır.
const SUGGEST_WAIT_MS = 150;
const query = $('query');
const suggestions = $('suggestions');
const results = $('results');

let suggestTimer;
let suggestRequest = new AbortController();
let searchRequest = new AbortController();
let typed = ''; // oklarla gezerken kutuya öneri yazılır, en üste dönünce bu geri gelir
let selected = -1;

const readHash = () => new URLSearchParams(location.hash.slice(1)).get('ara') ?? '';

function closeSuggestions() {
  clearTimeout(suggestTimer);
  suggestRequest.abort();
  selected = -1;
  suggestions.hidden = true;
  query.setAttribute('aria-expanded', 'false');
  query.removeAttribute('aria-activedescendant');
}

function showSuggestions(list) {
  closeSuggestions();
  suggestions.replaceChildren(
    ...list.map((text, i) => {
      const item = document.createElement('li');
      item.id = `suggestion-${i}`;
      item.role = 'option';
      item.ariaSelected = 'false';
      item.textContent = text;
      return item;
    })
  );
  suggestions.hidden = list.length === 0;
  query.setAttribute('aria-expanded', String(list.length > 0));
}

async function loadSuggestions() {
  suggestRequest = new AbortController();
  const { signal } = suggestRequest;
  const res = await fetch(`/api/suggest?q=${encodeURIComponent(typed)}`, { signal }).catch(() => null);
  const list = res?.ok ? await res.json().catch(() => []) : [];
  if (!signal.aborted) showSuggestions(list);
}

function select(index) {
  const items = [...suggestions.children];
  selected = index;
  items.forEach((item, i) => (item.ariaSelected = String(i === index)));
  query.value = items[index]?.textContent ?? typed;
  if (index < 0) query.removeAttribute('aria-activedescendant');
  else query.setAttribute('aria-activedescendant', items[index].id);
}

function submit(text) {
  closeSuggestions();
  if (!text.trim()) return;
  const hash = `#ara=${encodeURIComponent(text.trim())}`;
  if (location.hash === hash) openFromHash(); // aynı arama yeniden denenebilsin
  else location.hash = hash;
}

function resultItem(track) {
  const image = document.createElement('img');
  image.src = `https://i.ytimg.com/vi/${encodeURIComponent(track.videoId)}/mqdefault.jpg`;
  image.alt = '';
  image.loading = 'lazy';
  const length = document.createElement('span');
  length.textContent = track.duration ? formatTime(track.duration) : 'Canlı';
  const thumb = document.createElement('span');
  thumb.className = 'thumb';
  thumb.append(image, length);

  const title = document.createElement('strong');
  title.textContent = track.title;
  const note = document.createElement('span');
  note.textContent = track.author;
  const about = document.createElement('span');
  about.className = 'about';
  about.append(title, note);

  const button = document.createElement('button');
  button.type = 'button';
  button.append(thumb, about);
  button.addEventListener('click', () => play(track, button, note));
  const item = document.createElement('li');
  item.append(button);
  return item;
}

async function play(track, button, note) {
  button.disabled = true;
  const res = await fetch('/api/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoId: track.videoId }),
  }).catch(() => null);
  button.disabled = false;
  if (res?.status === 403) note.textContent = (await res.json()).text;
  else if (!res?.ok) note.textContent = res?.status === 404 ? 'Arama eskimiş, yeniden ara' : 'Eklenemedi, tekrar dene';
  else if ((await res.json()).started) location.hash = '#muzik';
  else note.textContent = 'Sıraya eklendi';
}

async function openFromHash() {
  const text = readHash();
  searchRequest.abort();
  searchRequest = new AbortController();
  const { signal } = searchRequest;
  closeSuggestions();
  document.body.classList.toggle('searching', text !== '');
  results.replaceChildren();
  $('search-status').textContent = text ? 'Aranıyor' : '';
  query.value = typed = text;
  if (!text) return;

  const res = await fetch(`/api/search?q=${encodeURIComponent(text)}`, { signal }).catch(() => null);
  const tracks = res?.ok ? await res.json().catch(() => null) : null;
  if (signal.aborted) return;
  if (!tracks) $('search-status').textContent = 'YouTube cevap vermedi, tekrar dene';
  else $('search-status').textContent = tracks.length ? '' : 'Bu aramaya bir şey bulamadım, başka türlü yazmayı dene';
  results.replaceChildren(...(tracks ?? []).map(resultItem));
}

query.addEventListener('input', () => {
  typed = query.value;
  clearTimeout(suggestTimer);
  suggestRequest.abort();
  if (typed.trim()) suggestTimer = setTimeout(loadSuggestions, SUGGEST_WAIT_MS);
  else closeSuggestions();
});
query.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeSuggestions();
  if (suggestions.hidden || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
  event.preventDefault();
  // -1 kutunun kendisi: listenin sonundan kutuya, kutudan listenin başına dönülür.
  const count = suggestions.children.length + 1;
  select(((selected + 1 + (event.key === 'ArrowDown' ? 1 : -1) + count) % count) - 1);
});
query.addEventListener('blur', closeSuggestions);
// Kutu odağı kaybederse liste tıklamadan önce kapanırdı.
suggestions.addEventListener('mousedown', (event) => event.preventDefault());
suggestions.addEventListener('click', ({ target }) => target.role === 'option' && submit(target.textContent));
$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  submit(query.value);
});
addEventListener('hashchange', openFromHash);
openFromHash();
