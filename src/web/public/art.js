// Komutlar sayfasında her komutun ne yaptığını anlatan görsel. Yalnız süs: ekran okuyucu açıklamayı okur.
// Nesne görselleri: Microsoft Fluent Emoji 3D (MIT, emoji/LICENSE). Her cihazda aynı görünür.
const image = (name) => el('img', { src: `/emoji/${name}.png`, alt: '' });
const picture = (name) => () => [image(name)];
const key = (path) => () => {
  const box = el('span', { className: 'key' });
  box.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`; // yalnız bu dosyadaki sabit çizimler
  return [box];
};
const card = (text, red) => el('span', { className: `card${red ? ' red' : ''}` }, text);
// Harf kutuları; sınıflar botun kelime oyunundaki renklerdir: g yeşil, y sarı, n yok.
const row = (word, colors = '') => el('span', { className: 'letters' }, ...[...word].map((letter, i) => el('span', { className: colors[i] ?? '' }, letter)));
const bar = (label, share) => {
  const line = el('span', { className: 'bar-line' }, el('span', {}, label), el('span', {}, `%${share}`));
  line.style.setProperty('--share', `${share}%`);
  return line;
};

const ART = {
  balance: picture('money-bag'), daily: picture('gift'), dukkan: picture('store'), enflasyon: picture('chart'), envanter: picture('package'),
  gonder: picture('money-wings'), leaderboard: picture('trophy'), satinal: picture('bags'), soygun: picture('ninja'), work: picture('briefcase'),

  adamasmaca: () => [row('D_LMU_')],
  blackjack: () => [el('span', { className: 'cards' }, card('A♠\uFE0E'), card('K♥\uFE0E', true))],
  cs2: picture('bullseye'),
  kelime: () => [row('KADER', 'ggngn'), row('KALEM', 'ggggg')],
  lineup: picture('bomb'), oyun: picture('gamepad'),
  slots: () => [el('span', { className: 'letters reels' }, ...Array.from({ length: 3 }, () => el('span', {}, image('gem'))))],
  trivia: picture('brain'),

  atasozu: picture('scroll'), burc: picture('crystal-ball'), capsle: picture('picture'), dolmus: picture('minibus'), eksi: picture('writing'),
  fal: picture('coffee'), sallama: picture('eight-ball'), ship: picture('hearts'), sok: picture('fire'),
  caption: picture('speech'), meme: picture('joy'),

  loop: key('M6 7h10l-3-3M16 7l-3 3M18 17H8l3 3M8 17l3-3M4 13V9a2 2 0 0 1 2-2M20 11v4a2 2 0 0 1-2 2'),
  np: picture('headphone'), pause: key('M8 5v14M16 5v14'), play: picture('note'), queue: picture('notes'), resume: key('M7 4.5v15l12-7.5z'),
  shuffle: key('M3 7h4l9 10h5M18 14l3 3-3 3M3 17h4l3-3.3M13 10.3L16 7h5M18 4l3 3-3 3'),
  skip: key('M5 5v14l10-7zM18.5 5v14'), stop: key('M6 6h12v12H6z'),

  poll: () => [el('span', { className: 'bars' }, bar('Evet', 70), bar('Hayır', 30))],
  remind: picture('alarm'), warn: picture('warning'), warnings: picture('clipboard'),

  afk: picture('sleeping'), avatar: picture('camera'), help: picture('book'), ping: picture('ping-pong'), site: key('M9 7h8v8M17 7 7 17'), serverinfo: picture('house'),
  seviye: () => [el('span', { className: 'bars' }, bar(`Seviye ${site.me.level}`, Math.round((site.me.current / site.me.needed) * 100)))],
  seviyeler: picture('medal'), userinfo: picture('person'),
};

function showArt(name) {
  const art = el('div', { className: 'art' }, ...(ART[name] ?? picture('robot'))());
  $('art').replaceChildren(art);
}
