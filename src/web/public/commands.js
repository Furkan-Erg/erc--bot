// Komutlar sayfası: seçili komut büyük durur, diğerleri altında yan yana akar. Veri pages.js'ten gelir.
const kinds = $('kinds');
const names = $('names');
let kind = 0;
let shown = null;
let items = [];

function showCommand(button) {
  if (button.ariaPressed === 'true') return;
  for (const other of names.children) other.ariaPressed = String(other === button);
  const { usage, description } = items[[...names.children].indexOf(button)];
  const [name, ...args] = usage.split(' ');
  $('command-name').textContent = name;
  showArt(name.slice(1));
  $('command-args').textContent = args.join(' ');
  $('command-text').textContent = description;
  // Botun yazımı: <zorunlu> ve [isteğe bağlı].
  $('command-hint').textContent = [
    args.some((a) => a.startsWith('<')) && '< > içini doldurman gerekir.',
    args.some((a) => a.startsWith('[')) && '[ ] içi isteğe bağlı.',
  ].filter(Boolean).join(' ');
}

function renderCommandPicker() {
  const query = lower($('search').value.trim());
  const key = query || kind;
  if (shown === key) return; // veri her tazelendiğinde seçim ve klavye odağı kaybolmasın
  shown = key;
  items = query
    ? site.commands.flatMap((g) => g.items.filter((c) => lower(`${g.title} ${c.usage} ${c.description}`).includes(query)))
    : site.commands[kind].items;

  kinds.replaceChildren(...site.commands.map((g, i) => {
    const button = el('button', { type: 'button' }, g.title);
    button.ariaPressed = String(!query && i === kind);
    return button;
  }));
  names.replaceChildren(...items.map((c) => el('button', { type: 'button' }, c.usage.split(' ')[0].slice(1))));
  $('art').hidden = items.length === 0;
  $('command').hidden = items.length === 0;
  $('no-command').hidden = items.length > 0;
  $('no-command').textContent = items.length ? '' : `“${$('search').value.trim()}” ile eşleşen komut yok. Daha kısa bir kelime dene.`;
  if (items.length) showCommand(names.firstElementChild);
}

kinds.addEventListener('click', ({ target }) => {
  if (!target.matches('button')) return;
  kind = [...kinds.children].indexOf(target);
  $('search').value = '';
  renderCommandPicker();
  kinds.children[kind].focus();
});
// Fareyle üstüne gelmek, klavyeyle gezmek ya da dokunmak komutu seçer.
// mouseover değil: liste değişince duran farenin altına gelen komutu da seçerdi.
for (const type of ['click', 'focusin', 'mousemove']) {
  names.addEventListener(type, ({ target }) => target.matches('button') && showCommand(target));
}
