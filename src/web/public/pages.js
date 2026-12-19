// Müzik dışındaki sayfalar. İşlemleri bot yapar, burada yalnız istek gönderilir ve yanıtı gösterilir.
const number = new Intl.NumberFormat('tr-TR');
const money = (amount) => `${number.format(amount)} TL`;
const lower = (text) => text.toLocaleLowerCase('tr-TR');

const FUN = [
  { command: 'fal', label: 'Kahve falı', button: 'Falıma bak' },
  { command: 'burc', label: 'Günlük burç', button: 'Yorumu oku', fields: [{ name: 'burc', label: 'Burcun', options: () => site.zodiac.map((z) => [z, z]) }] },
  { command: 'slots', label: 'Slot', button: 'Kolu çek', fields: [{ name: 'bet', label: 'Bahis (TL)', type: 'number' }], hint: slotHint },
  { command: 'ship', label: 'Uyum testi', button: 'Uyuma bak', fields: [{ name: 'kisi1', label: 'Seninle kim', options: memberOptions }] },
  { command: 'sok', label: 'Laf sokma', button: 'Lafı sok', fields: [{ name: 'user', label: 'Kime', options: () => [['', 'Kendime'], ...memberOptions()], optional: true }] },
  { command: 'sallama', label: 'Sallama cevap', button: 'Cevap ver', fields: [{ name: 'soru', label: 'Sorun', type: 'text' }] },
  { command: 'eksi', label: 'Sözlük girdisi', button: 'Girdiyi yaz', fields: [{ name: 'baslik', label: 'Başlık', type: 'text' }] },
  { command: 'dolmus', label: 'Dolmuş yazısı', button: 'Yazıyı göster' },
  { command: 'atasozu', label: 'Atasözü', button: 'Atasözü söyle' },
];

let site = null;
let fun = FUN[0];

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function memberOptions() {
  return site.members.map((m) => [m.id, m.name]);
}

function slotHint() {
  const prizes = site.slots.map((s) => `üç ${s.emoji} ${s.multiplier} kat`).join(', ');
  return `Cebinde ${money(site.me.balance)} var. Kazandıran üçlüler: ${prizes}. İkili gelirse bahsin geri döner.`;
}

// Yanıtlardaki Discord biçimi: **kalın** ve _italik_. Metin hiçbir zaman HTML olarak yorumlanmaz.
function formatted(text) {
  return text.split(/(\*\*.+?\*\*|_[^_\n]+_)/g).map((part) => {
    if (/^\*\*.+\*\*$/.test(part)) return el('strong', {}, part.slice(2, -2));
    if (/^_[^_]+_$/.test(part)) return el('em', {}, part.slice(1, -1));
    return part;
  });
}

function showReply(box, { tone, title, text, footer }) {
  box.dataset.tone = tone;
  box.replaceChildren(
    ...(title ? [el('h3', {}, title)] : []),
    el('p', {}, ...formatted(text)),
    ...(footer ? [el('small', {}, footer)] : [])
  );
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' }); // telefonda cevap ekranın altında kalabiliyor
}

async function loadSite() {
  const res = await fetch('/api/site').catch(() => null);
  if (res?.status === 401) return location.reload(); // oturum bitmiş, giriş ekranı gelir
  const next = res?.ok ? await res.json().catch(() => null) : null;
  if (!next) return setStatus('Veriler yüklenemedi, sayfayı yenile', true);
  const first = !site;
  const membersChanged = JSON.stringify(next.members) !== JSON.stringify(site?.members);
  site = next;
  // Seçim kutuları yalnız üyeler değişince yenilenir, yoksa kullanıcının seçimi silinir.
  if (membersChanged) {
    for (const select of document.querySelectorAll('[data-members]')) select.replaceChildren(...options(memberOptions()));
  }
  if (first) pickFun(fun);
  return renderSite();
}

function options(pairs) {
  return pairs.map(([value, label]) => el('option', { value }, label));
}

function renderSite() {
  const { me, inflation } = site;
  $('demo').hidden = !site.demo;
  $('leave').hidden = site.demo;
  $('balance').textContent = money(me.balance);
  // Liste yeniden çizilince klavyeyle gezen kullanıcı yerini kaybetmesin.
  const focused = [...$('shop').children].findIndex((li) => li.contains(document.activeElement));
  $('shop').replaceChildren(...site.shop.map(shopRow));
  $('shop').children[focused]?.querySelector('button').focus();

  const time = inflation.nextRunAt && new Date(inflation.nextRunAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  $('inflation').textContent =
    `${money(inflation.threshold)} üstündeki para zamanla erir. ` +
    (inflation.maxLoss > 0 ? `Sıradaki zam${time ? ` saat ${time}` : ''}, cebinden en fazla ${money(inflation.maxLoss)} gider.` : 'Şu an senin parana dokunmuyor.');

  $('level').textContent = `${me.level}. seviyedesin, sunucuda ${me.rank}. sıradasın`;
  $('xp').max = me.needed;
  $('xp').value = me.current;
  $('xp-text').textContent = `Sonraki seviyeye ${number.format(me.needed - me.current)} XP kaldı. Discord'da yazdıkça kazanırsın.`;

  renderTable('rich', site.rich, (r) => [money(r.balance)], "Henüz kimsenin parası yok. İlk harçlığı Cüzdan sayfasından alabilirsin.");
  renderTable('active', site.active, (r) => [r.level, number.format(r.xp)], "Henüz XP kazanan yok. Discord'da yazan ilk kişi ol.");
  renderCommandPicker();
  if ($('fun-hint')) $('fun-hint').textContent = fun.hint();
}

function shopRow(item) {
  const button = el('button', {}, 'Satın al');
  button.setAttribute('aria-label', `${item.name} satın al, ${money(item.price)}`);
  const form = el('form', {}, el('input', { type: 'hidden', name: 'urun', value: item.id }), button);
  form.dataset.command = 'satinal';
  return el('li', {},
    el('div', { className: 'what' },
      el('strong', {}, item.name),
      el('span', {}, item.description),
      ...(item.owned ? [el('span', { className: 'owned' }, `Sende ${item.owned} tane var`)] : [])),
    el('span', { className: 'price' }, money(item.price)),
    form);
}

function renderTable(id, rows, cells, emptyText) {
  const columns = $(id).closest('table').querySelectorAll('th').length;
  $(id).replaceChildren(...(rows.length
    ? rows.map((row, i) => el('tr', { className: row.id === site.me.id ? 'me' : '' },
        el('td', {}, i + 1),
        el('td', {}, row.name, ...(row.id === site.me.id ? [' (sen)'] : [])),
        ...cells(row).map((cell) => el('td', { className: 'num' }, cell))))
    : [el('tr', {}, el('td', { colSpan: columns }, emptyText))]));
}

function pickFun(next) {
  fun = next;
  $('picker').replaceChildren(...FUN.map((f) => {
    const button = el('button', { type: 'button', onclick: () => { pickFun(f); $('picker').children[FUN.indexOf(f)].focus(); } }, f.label);
    button.setAttribute('aria-pressed', String(f === fun));
    return button;
  }));

  const form = $('fun-form');
  form.dataset.command = fun.command;
  form.replaceChildren(
    ...(fun.fields ?? []).map((field) => {
      const input = field.options
        ? el('select', {}, ...options(field.options()))
        : el('input', { type: field.type, maxLength: 200, autocomplete: 'off', ...(field.type === 'number' && { min: 1, step: 1, value: 10 }) });
      input.name = field.name;
      input.required = !field.optional;
      return el('label', {}, `${field.label} `, input);
    }),
    el('button', { className: 'primary' }, fun.button),
    ...(fun.hint ? [el('p', { id: 'fun-hint' }, fun.hint())] : [])
  );
  const sign = form.parentElement.querySelector('.reply');
  sign.replaceChildren(el('p', {}, 'Botun cevabı bu camda çıkar.'));
  sign.dataset.tone = 'idle';
}

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!form.dataset.command) return;
  event.preventDefault();
  if (form.ariaBusy === 'true') return; // çift tıklama iki kez harcamasın
  form.ariaBusy = 'true';
  const box = form.closest('[data-desk]').querySelector('.reply');
  const result = await fetch('/api/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: form.dataset.command, options: Object.fromEntries(new FormData(form)) }),
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  form.ariaBusy = 'false';
  showReply(box, result ?? { tone: 'error', text: 'Bota ulaşılamadı. Cüzdanını kontrol edip tekrar dene.' });
  loadSite();
});
$('search').addEventListener('input', () => site && renderCommandPicker());

function openPage() {
  const links = [...document.querySelectorAll('nav a')];
  const link = links.find((a) => a.hash === location.hash) ?? links[0];
  for (const a of links) {
    if (a === link) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  for (const page of document.querySelectorAll('[data-page]')) page.hidden = `#${page.dataset.page}` !== link.hash;
  document.title = `${link.textContent} | ercü-bot`;
  window.scrollTo(0, 0);
  if (state) applyState({ ...state, position: livePosition() });
  loadSite();
}
// Cüzdanın çekmeceleri: aynı anda biri açık kalır, açık olana basınca kapanır.
$('drawers').addEventListener('click', ({ target }) => {
  if (!target.matches('button')) return;
  for (const button of $('drawers').children) {
    const open = button === target && button.ariaExpanded !== 'true';
    button.ariaExpanded = String(open);
    $(button.getAttribute('aria-controls')).hidden = !open;
  }
});
window.addEventListener('hashchange', openPage);
document.addEventListener('visibilitychange', () => document.hidden || loadSite());
openPage();
